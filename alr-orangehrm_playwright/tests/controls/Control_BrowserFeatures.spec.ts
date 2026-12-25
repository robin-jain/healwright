import { test, expect } from '@playwright/test';

test.describe('Control Browser Features', () => {
  test('reads browser feature state and cookies', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('https://example.com');

    await page.evaluate(() => document.cookie = 'feature=playwright');
    const viewport = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      platform: navigator.platform,
      cookie: document.cookie,
    }));

    expect(viewport.width).toBeGreaterThan(0);
    expect(viewport.height).toBeGreaterThan(0);
    expect(viewport.cookie).toContain('feature=playwright');
    expect(viewport.platform).toBeTruthy();
  });
});
