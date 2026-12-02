import { expect, test, type Page } from '@playwright/test';

async function enterMermaidPalace(page: Page) {
  await page.goto('/');
  await page.locator('#cta').click();
  await page.keyboard.press('KeyT');
  await page.locator('#castle-palace-tabs [data-palace-kind="mermaid"]').click({ timeout: 10_000 });
  await expect(
    page.getByRole('heading', { name: /Cung Điện Nàng Tiên Cá Đại Dương/ }),
  ).toBeVisible();
}

test('Ngọc Trai introduces her palace and lagoon in text and Vietnamese speech on a small screen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        cancel: () => {},
        getVoices: () => [],
        speak: ({ text, lang }: SpeechSynthesisUtterance) => {
          document.documentElement.dataset['narration'] = text;
          document.documentElement.dataset['narrationLanguage'] = lang;
        },
      },
    });
  });
  await enterMermaidPalace(page);

  const greeting = page.getByRole('button', { name: 'Gặp Nàng Tiên Cá' });
  const story = page.getByRole('region', { name: 'Nàng Tiên Cá Ngọc Trai' });
  await greeting.click();
  await expect(greeting).toHaveAttribute('aria-expanded', 'true');
  await expect(story).toBeFocused();
  await expect(story).toContainText('Vịnh Tiên Cá Ngọc Bích là nhà của mình');
  await expect(story).toContainText('đèn vỏ sò');
  const box = (await story.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.y + box.height).toBeLessThanOrEqual(568);

  await story.getByRole('button', { name: 'Nghe Ngọc Trai kể' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-narration-language', 'vi-VN');
  await expect(page.locator('html')).toHaveAttribute('data-narration', /đàn cá con/);
  await page.keyboard.press('Escape');
  await expect(story).toBeHidden();
  await expect(greeting).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(story).toBeVisible();
  await story.getByRole('button', { name: 'Đóng lời chào' }).click();
  await expect(greeting).toHaveAttribute('aria-expanded', 'false');
  expect(errors).toEqual([]);
});

test('the player can walk up to Ngọc Trai, greet her, and exit into her lagoon', async ({
  page,
}) => {
  await enterMermaidPalace(page);
  await page.keyboard.down('KeyW');
  await expect(page.locator('.castle-zone-prompt')).toContainText(/Ngọc Trai.*Space/, {
    timeout: 8000,
  });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Space');
  await expect(page.getByRole('region', { name: 'Nàng Tiên Cá Ngọc Trai' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.locator('#mermaid-story')).toBeHidden();
  await page.locator('#exit-castle-btn').click();
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().currentRegionId))
    .toBe('mermaid_lagoon');
  await expect(page.getByRole('button', { name: 'Gặp Nàng Tiên Cá' })).toBeHidden();
});
