import { test, expect } from '@playwright/test';

test.describe('Control Keyboard Actions', () => {
  test('types text and presses keys for a form interaction', async ({ page }) => {
    await page.setContent(`
      <input id="name" />
      <div id="status">empty</div>
      <script>
        document.getElementById('name').addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            document.getElementById('status').textContent = 'submitted';
          }
        });
      </script>
    `);

    const input = page.locator('#name');
    await input.focus();
    await page.keyboard.type('Playwright');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await expect(input).toHaveValue('Playwright');
    await expect(page.locator('#status')).toHaveText('submitted');
  });
});
