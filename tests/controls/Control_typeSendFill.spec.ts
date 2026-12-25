import { test, expect } from '@playwright/test';

test.describe('Control typeSendFill', () => {
  test('uses fill and typing interactions on text inputs', async ({ page }) => {
    await page.setContent(`
      <input id="typed" />
      <input id="filled" />
    `);

    await page.locator('#typed').type('Type method');
    await page.locator('#filled').fill('Fill method');

    await expect(page.locator('#typed')).toHaveValue('Type method');
    await expect(page.locator('#filled')).toHaveValue('Fill method');
  });
});
