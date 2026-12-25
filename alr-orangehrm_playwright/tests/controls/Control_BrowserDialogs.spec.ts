import { test, expect } from '@playwright/test';

test.describe('Control Browser Dialogs', () => {
  test('handles alert, confirm, and prompt dialogs', async ({ page }) => {
    await page.setContent(`
      <button id="alert">Alert</button>
      <button id="confirm">Confirm</button>
      <button id="prompt">Prompt</button>
      <script>
        document.getElementById('alert').onclick = () => alert('Hello from alert');
        document.getElementById('confirm').onclick = () => {
          const result = confirm('Accept?');
          document.body.setAttribute('data-confirm', String(result));
        };
        document.getElementById('prompt').onclick = () => {
          const value = prompt('Name?', 'Playwright');
          document.body.setAttribute('data-prompt', value || '');
        };
      </script>
    `);

    page.once('dialog', async (dialog) => {
      expect(dialog.type()).toBe('alert');
      expect(dialog.message()).toBe('Hello from alert');
      await dialog.accept();
    });
    await page.locator('#alert').click();

    page.once('dialog', async (dialog) => {
      expect(dialog.type()).toBe('confirm');
      await dialog.accept();
    });
    await page.locator('#confirm').click();
    await expect(page.locator('body')).toHaveAttribute('data-confirm', 'true');

    page.once('dialog', async (dialog) => {
      expect(dialog.type()).toBe('prompt');
      expect(dialog.defaultValue()).toBe('Playwright');
      await dialog.accept('Ada');
    });
    await page.locator('#prompt').click();
    await expect(page.locator('body')).toHaveAttribute('data-prompt', 'Ada');
  });
});
