import type { Page } from '@playwright/test';
import { expect, open, test } from './fixtures.ts';

const picker = (page: Page) => page.getByRole('combobox').first();
const list = (page: Page) => page.getByRole('listbox');

test('a click opens the list and choosing an option changes the scenario', async ({ page }) => {
  await open(page, '#/');
  await picker(page).click();
  await expect(list(page)).toBeVisible();
  await list(page).getByRole('option', { name: /^TB/ }).click();
  await expect(list(page)).toBeHidden();
  await expect(picker(page)).toContainText('TB');
});

// (the default scenario follows the game: these tests read it rather than name it)
test('the keyboard opens, moves and chooses; Escape closes', async ({ page }) => {
  await open(page, '#/');
  const start = (await picker(page).textContent()) ?? '';
  await picker(page).focus();
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list(page)).toBeHidden();
  await expect(picker(page)).toHaveText(start);
  await page.keyboard.press('Enter');
  // (the list opens on the selected option: wait for its focus, as a person would before pressing a key)
  await expect(list(page).getByRole('option', { selected: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const next = list(page).locator('[role="option"]:focus');
  await expect(next).not.toHaveAttribute('aria-selected', 'true');
  const nextLabel = (await page.locator(`[id="${await next.getAttribute('aria-labelledby')}"]`).textContent()) ?? '';
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeHidden();
  await expect(picker(page)).toHaveText(nextLabel);
});

test('a disabled option can not be chosen', async ({ page }) => {
  await open(page, '#/');
  const start = (await picker(page).textContent()) ?? '';
  await picker(page).click();
  // (scenarios the tier list doesn't rank yet: "Not in the tier list yet")
  const disabled = list(page).getByRole('option', { disabled: true }).first();
  await expect(disabled).toHaveAttribute('aria-disabled', 'true');
  await disabled.click({ force: true });
  await expect(list(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker(page)).toHaveText(start);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('a tap opens the list and a tap chooses', async ({ page }) => {
    await open(page, '#/');
    await picker(page).tap();
    await expect(list(page)).toBeVisible();
    await list(page)
      .getByRole('option', { name: /^Unity/ })
      .tap();
    await expect(list(page)).toBeHidden();
    await expect(picker(page)).toContainText('Unity');
  });
});
