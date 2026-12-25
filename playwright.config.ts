import { defineConfig } from '@playwright/test';
import { defaultSelfHealingOptions, type SelfHealingOptions } from './alr/types';
import { loadAppConfig } from './src/config/environment';

const appConfig = loadAppConfig();
type FrameworkWorkerOptions = {
  selfHealing: SelfHealingOptions;
};

function getSelfHealingOptions(): SelfHealingOptions {
  const mode = process.env.SELF_HEALING_MODE;
  if (mode === undefined) {
    return defaultSelfHealingOptions;
  }
  if (mode !== 'adaptive' && mode !== 'predictive' && mode !== 'adaptive-predictive') {
    throw new Error(
      'SELF_HEALING_MODE must be "adaptive", "predictive", or "adaptive-predictive"',
    );
  }
  return { ...defaultSelfHealingOptions, mode };
}

export default defineConfig<{}, FrameworkWorkerOptions>({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60000,
  expect: { timeout: 10000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['junit', { outputFile: 'test-results/junit/results.xml' }],
  ],
  use: {
    baseURL: appConfig.baseURL,
    actionTimeout: appConfig.actionTimeoutMs,
    navigationTimeout: appConfig.navigationTimeoutMs,
    screenshot: 'on',
    trace: 'on',
    video: 'on',
    headless: false,
    selfHealing: getSelfHealingOptions(),
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
