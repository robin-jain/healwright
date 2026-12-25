import { test, expect } from '@playwright/test';

test.describe('Control Web Elements', () => {
  test('finds and asserts element visibility and text', async ({ page }) => {
    await page.setContent(`
      <button id="toggle">Toggle</button>
      <p id="status">Hidden</p>
      <script>
        document.getElementById('toggle').addEventListener('click', () => {
          document.getElementById('status').textContent = 'Visible';
        });
      </script>
    `);

    const status = page.locator('#status');
    await expect(status).toBeVisible();
    await expect(status).toHaveText('Hidden');

    await page.locator('#toggle').click();
    await expect(status).toHaveText('Visible');
  });
});
