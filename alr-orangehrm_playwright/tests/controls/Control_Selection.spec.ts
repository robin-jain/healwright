import { test, expect } from '@playwright/test';

test.describe('Control Selection', () => {
  test('checks a checkbox and verifies selection state', async ({ page }) => {
    await page.setContent(`
      <label><input id="agree" type="checkbox" /> Agree</label>
    `);

    const checkbox = page.locator('#agree');
    await checkbox.check();
    await expect(checkbox).toBeChecked();
  });
});
