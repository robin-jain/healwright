import { test, expect } from '@playwright/test';

test.describe('Control Dynamic Controls', () => {
  test('enables and disables fields dynamically', async ({ page }) => {
    await page.setContent(`
      <button id="toggle">Toggle</button>
      <input id="name" type="text" disabled />
      <input id="check" type="checkbox" />
    `);

    const input = page.locator('#name');
    await expect(input).toBeDisabled();

    await page.locator('#toggle').click();
    await expect(input).toBeEnabled();
    await input.fill('Playwright');
    await expect(input).toHaveValue('Playwright');
  });
});
