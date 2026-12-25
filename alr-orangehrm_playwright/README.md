# OrangeHRM Playwright Framework

Enterprise-oriented Playwright automation framework using TypeScript, fixtures, Page Object Model, environment-specific dotenv files, and per-step screenshots.

## Setup

```bash
npm install
npx playwright install chromium
```

Set credentials in the shell, CI secret store, or the selected `.env.<target>` file. Shell and CI values override credentials from the environment file:

```bash
export ORANGEHRM_USERNAME=Admin
export ORANGEHRM_PASSWORD=your-password
```

Local environment files are loaded automatically from `config/.env.dev`, `config/.env.uat`, or `config/.env.prod` based on `TARGET_ENV`:

```text
config/.env.dev
config/.env.uat
config/.env.prod
```

Use `config/.env.example` as the template. Each `config/.env.<target>` file contains the complete non-secret application configuration. Shell and CI variables take precedence over values from local files.

Custom step screenshots are enabled in dev and UAT and disabled in prod through `CAPTURE_STEP_SCREENSHOTS`. Playwright's built-in failure screenshots remain controlled by `use.screenshot` in `playwright.config.ts`.

## Run

```bash
npm run typecheck
npm run test:dev
npm run test:smoke
npm run test:prod
npm run test:report
```

Select an environment with `TARGET_ENV=dev`, `TARGET_ENV=uat`, or `TARGET_ENV=prod`. When `TARGET_ENV` is not provided, UAT is loaded by default. Test commands always run Chromium in headed mode. The environment files use the public OrangeHRM demo host and must be replaced with approved deployment URLs before UAT or production execution.

Test data is stored in one file per environment:

```text
test-data/testdata_dev.json
test-data/testdata_uat.json
test-data/testdata_prod.json
```

Each file is keyed by test-case name. For example, `testData.Test_case_001` selects the `Test_case_001` data set. JSON contains functional test input values only. Login credentials come from the selected `config/.env.<target>` file or shell/CI variables. Fields are optional so a case can contain only the values needed by that test.

All Page Objects are created by `src/fixtures/test.ts`; test files should consume fixtures rather than instantiate pages directly. Named steps create screenshots in each test's Playwright output directory. Production tests are tagged `@readonly` and should run only with protected CI credentials and approval.

## Self-healing locators

Self-healing is disabled by default. Configure `use.selfHealing` in `playwright.config.ts`:

```ts
selfHealing: { enabled: true, mode: 'adaptive' }
```

Adaptive mode learns and saves up to three verified alternatives when the primary locator works. On the first adaptive run, a missing page registry is created after the primary resolves successfully. Predictive mode can use saved candidates or infer runtime candidates from the key and DOM without an Adaptive run or existing registry. The independent `adaptive-predictive` mode combines these behaviors: it learns when the primary works, then tries learned candidates and falls back to Predictive runtime inference if they are unavailable or fail validation. All modes allow a missing or hidden primary locator up to five seconds to become visible before fallback. Console messages identify the selected mode, locator key, primary selector, and fallback candidates; sensitive locator values are redacted. Fallbacks must identify one visible, enabled element (and an editable textbox); ambiguous matches fail rather than guessing. Page objects keep simple primary `Locator` fields, while page JSON files can store learned metadata and candidates. Healing and learning events are attached to the Playwright report.

The mode can be selected for a test run without editing the config:

```sh
SELF_HEALING_MODE=predictive TARGET_ENV=uat npx playwright test tests/dashboard/dashboard.spec.ts --workers=1
```

`SELF_HEALING_MODE` accepts `adaptive`, `predictive`, or `adaptive-predictive`; the modes are independently selectable and default to the configured adaptive mode.

Run the isolated resolver tests with:

```bash
npx playwright test --config=alr/playwright.config.ts
```
# automation_playwright-ts
