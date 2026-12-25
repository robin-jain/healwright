import { test, expect } from '@playwright/test';

test.describe('Control Shadow Element', () => {
  test('reads a text node from inside a shadow root', async ({ page }) => {
    await page.goto("https://selectorshub.com/xpath-practice-page/");
    await page.locator("[placeholder='enter name']").fill("Mani");
      expect(await page.locator("[placeholder='enter name']").inputValue()).toBe("Mani");
      await page.locator("[qaid='country'] #pizza").fill("Test");
      expect(await page.locator("[qaid='country'] #pizza").inputValue()).toBe("Test");

  });
});
