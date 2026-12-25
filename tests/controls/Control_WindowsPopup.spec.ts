import { test, expect } from '@playwright/test';

test.describe('Control Windows Popup', () => {
  test('opens a popup and checks the new page title', async ({ page }) => {
    await page.setContent(`
      <button id="open">Open</button>
      <script>
        document.getElementById('open').addEventListener('click', () => {
          window.open('https://example.com', '_blank');
        });
      </script>
    `);

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('#open').click(),
    ]);

    await expect(popup).toHaveTitle(/Example Domain/);
  });
});
