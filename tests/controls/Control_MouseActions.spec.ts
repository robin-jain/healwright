import { test, expect } from '@playwright/test';

test.describe('Control Mouse Actions', () => {
  test('hovers and clicks a control element', async ({ page }) => {
    await page.setContent(`
      <button id="hover-target" style="margin:50px">Hover me</button>
      <div id="status">idle</div>
      <script>
        const box = document.getElementById('hover-target');
        box.addEventListener('mouseenter', () => {
          document.getElementById('status').textContent = 'hovered';
        });
        box.addEventListener('click', () => {
          document.getElementById('status').textContent = 'clicked';
        });
      </script>
    `);

    await page.locator('#hover-target').hover();
    await expect(page.locator('#status')).toHaveText('hovered');

    await page.locator('#hover-target').click();
    await expect(page.locator('#status')).toHaveText('clicked');
  });
});
