import { test as base, expect } from '@playwright/test';
import { loadAppConfig, type AppConfig } from '../config/environment';
import { defaultSelfHealingOptions, type SelfHealingOptions } from '../../alr/types';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/LoginPage';

export type FrameworkFixtures = {
  loginPage: LoginPage;
  dashboardPage: DashboardPage;
};

type FrameworkWorkerFixtures = {
  appConfig: AppConfig;
  selfHealing: SelfHealingOptions;
};

export const test = base.extend<FrameworkFixtures, FrameworkWorkerFixtures>({
  appConfig: [
    async ({}, use) => {
      await use(loadAppConfig());
    },
    { scope: 'worker' },
  ],
  selfHealing: [defaultSelfHealingOptions, { scope: 'worker', option: true }],
  loginPage: async ({ page, appConfig, selfHealing }, use, testInfo) => {
    await use(new LoginPage(page, testInfo, appConfig, selfHealing));
  },
  dashboardPage: async ({ page, appConfig, selfHealing }, use, testInfo) => {
    await use(new DashboardPage(page, testInfo, appConfig, selfHealing));
  },
});
export { expect };