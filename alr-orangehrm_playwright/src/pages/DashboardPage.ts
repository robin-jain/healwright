import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import type { SelfHealingOptions } from '../../alr/types';
import type { AppConfig } from '../config/environment';
import { BasePage } from './BasePage';

export class DashboardPage extends BasePage {
  private readonly dashboardHeading = this.page.getByRole('heading', { name: /dashboard/i });
  private readonly userMenu = this.page.locator('.oxd-userdropdown-tab');
  private readonly logoutLink = this.page.getByRole('menuitem', { name: /logout/i });

  constructor(page: Page, testInfo: TestInfo, appConfig: AppConfig, selfHealing: SelfHealingOptions) {
    super(page, testInfo, appConfig, selfHealing);
  }

  async expectLoaded(heading = 'Dashboard'): Promise<void> {
    await expect(this.page).toHaveURL(/dashboard/);
    const dashboardHeading = await this.locatorResolver.resolve(
      'DashboardPage.dashboardHeading',
      this.dashboardHeading,
    );
    await expect(dashboardHeading).toHaveText(heading);
  }

  async expectWidgetsLoaded(): Promise<void> {
    await expect(this.page.getByText('Time at Work', { exact: true })).toBeVisible();
    await expect(this.page.getByText('My Actions', { exact: true })).toBeVisible();
    await expect(this.page.getByText('Quick Launch', { exact: true })).toBeVisible();
  }

  async logout(): Promise<void> {
    await this.uiActions.click(
      await this.locatorResolver.resolve('DashboardPage.userMenu', this.userMenu),
      'Open user menu',
    );
    await this.uiActions.click(
      await this.locatorResolver.resolve('DashboardPage.logoutLink', this.logoutLink),
      'Click Logout',
    );
  }
}
