import { test, expect } from '@playwright/test';

test.describe('Control Synchronization', () => {
  test('waits for a delayed UI update before asserting', async ({ page }) => {
    await page.setContent(`
      <button id="start">Start</button>
      <div id="message">loading</div>
      <script>
        document.getElementById('start').addEventListener('click', () => {
          setTimeout(() => {
            document.getElementById('message').textContent = 'ready';
          }, 500);
        });
      </script>
    `);

    await page.locator('#start').click();
    await expect(page.locator('#message')).toHaveText('ready', { timeout: 5000 });
  });
});
