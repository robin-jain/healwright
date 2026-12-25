import { test, expect } from '@playwright/test';

test.describe('Control Navigation', () => {
  test('navigates to a new page and moves back and forward', async ({ page }) => {
    await page.setContent(`
      <a id="link" href="#second">Go to second</a>
      <div id="second" style="display:none">Second page</div>
    `);

    await page.locator('#link').click();
    await expect(page).toHaveURL(/#second/);

    await page.goBack();
    await expect(page).toHaveURL(/about:blank|#?$/);

    await page.goForward();
    await expect(page).toHaveURL(/#second/);
  });
});
