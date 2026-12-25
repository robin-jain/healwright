import type { Page, TestInfo } from '@playwright/test';
import { LocatorResolver } from '../../alr/locatorResolver';
import type { SelfHealingOptions } from '../../alr/types';
import type { AppConfig } from '../config/environment';
import { UiActions } from '../utils/UiActions';

export abstract class BasePage {
  protected readonly uiActions: UiActions;
  protected readonly locatorResolver: LocatorResolver;

  constructor(
    protected readonly page: Page,
    testInfo: TestInfo,
    appConfig: AppConfig,
    selfHealing: SelfHealingOptions,
  ) {
    this.uiActions = new UiActions(page, testInfo, appConfig);
    this.locatorResolver = new LocatorResolver(page, testInfo, selfHealing);
  }

  async waitForReady(): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded');
  }
}
