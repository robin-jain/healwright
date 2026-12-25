import { test, expect } from '@playwright/test';

test.describe('Control Files', () => {
  test('uploads a file and verifies the selected file name', async ({ page }) => {
    await page.setContent(`
      <input id="file" type="file" />
      <div id="file-name"></div>
      <script>
        document.getElementById('file').addEventListener('change', (event) => {
          const file = event.target.files?.[0];
          document.getElementById('file-name').textContent = file ? file.name : '';
        });
      </script>
    `);

    await page.locator('#file').setInputFiles('test-data/testdata_dev.json');
    await expect(page.locator('#file-name')).toHaveText('testdata_dev.json');
  });
});
