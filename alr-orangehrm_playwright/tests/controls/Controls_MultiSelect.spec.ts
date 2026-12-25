import { test, expect } from '@playwright/test';

test.describe('Controls MultiSelect', () => {
  test('selects multiple options from a multiselect', async ({ page }) => {
    await page.setContent(`
      <select id="skills" multiple>
        <option value="js">JavaScript</option>
        <option value="ts">TypeScript</option>
        <option value="py">Python</option>
      </select>
    `);

    const skills = page.locator('#skills');
    await skills.selectOption(['js', 'ts']);

    await expect(skills).toHaveValues(['js', 'ts']);
  });
});
