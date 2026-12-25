import { test,expect } from '../../src/fixtures/test';
import { loadTestCaseData } from '../../src/utils/testCaseData';

test.describe('Dashboard', () => {
  test('authenticated user can view the dashboard @smoke @readonly', async ({
    loginPage,
    dashboardPage,
    appConfig,
  }) => {
    const test_case_data = loadTestCaseData(appConfig, 'Test_case_002');

    await test.step('Open the OrangeHRM login page', async () => {
      await loginPage.navigate(appConfig.loginPath);
    });
    await test.step('Sign in with the environment account', async () => {
      await loginPage.login(appConfig.username, appConfig.password);
    });
    await test.step('Verify dashboard content', async () => {
      await dashboardPage.expectLoaded(test_case_data.expectedDashboard ?? 'Dashboard');
    });
    await test.step('Verify dashboard widgets are visible', async () => {
      await dashboardPage.expectWidgetsLoaded();
    });
    await test.step('Log test case data', async () => {
      console.log(`Test Case Data Name: ${test_case_data.name}`);
      console.log(`Test Case Data Last Name: ${test_case_data.lastName}`);
      console.log(`Test Case Data Expected Dashboard: ${test_case_data.expectedDashboard}`);
      console.log(expect(test_case_data).toEqual({
        name: 'robin',
        lastName: 'jain',
        expectedDashboard: 'Dashboard'
      }));
    });
  });
});
