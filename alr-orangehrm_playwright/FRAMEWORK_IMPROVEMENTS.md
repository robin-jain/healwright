# Playwright Framework Improvements

This document tracks improvements for the core automation framework. Production safety controls are intentionally excluded because they are handled separately.

## Current Strengths

- TypeScript with strict compiler settings
- Playwright fixtures and Page Object Model
- Shared UI action wrapper
- Environment-specific configuration and test data
- Named test steps and custom screenshots
- HTML and JUnit reporting
- Reproducible dependency installation with `package-lock.json`

## Priority 1: Framework Reliability

### 1. Use one test-scoped configuration instance

**Gap:** `loadAppConfig()` is called from Playwright configuration, tests, and page-object construction. Configuration loading also mutates `process.env`.

**Improvement:** Load the typed configuration once and expose it through a Playwright fixture. Pass that instance to page objects and utilities.

**Acceptance criteria:**

- A test reads configuration from a fixture instead of calling `loadAppConfig()` directly.
- Page objects do not load configuration independently.
- Configuration loading has no mutable global side effects.
- A single test uses one consistent configuration object.

**Primary files:**

- `src/config/environment.ts`
- `src/fixtures/test.ts`
- `src/pages/BasePage.ts`
- `playwright.config.ts`

### 2. Make action and screenshot state test-scoped

**Gap:** Each `UiActions` instance owns its own step counter. Step numbers can restart when a test uses multiple page objects.

**Improvement:** Move the action context and step counter to a test-scoped fixture shared by all page objects in that test.

**Acceptance criteria:**

- Screenshot numbering is sequential across all page objects in one test.
- The counter resets for every test.
- Page objects use the same action context.
- Screenshot naming remains deterministic.

**Primary files:**

- `src/fixtures/test.ts`
- `src/utils/UiActions.ts`
- `src/pages/BasePage.ts`
- `src/utils/step.ts`

### 3. Define a consistent synchronization strategy

**Gap:** Navigation waits only for `domcontentloaded`, and action wrappers do not wait for meaningful application state.

**Improvement:** Make page objects own business-state waits and use explicit Playwright assertions for readiness. Avoid arbitrary sleeps.

**Acceptance criteria:**

- Login navigation waits for the login form to be visible.
- Login completion waits for a dashboard-ready condition.
- Logout waits for the login page or login form.
- Actions fail with useful timeout messages.
- No fixed-duration sleeps are introduced.

**Primary files:**

- `src/pages/LoginPage.ts`
- `src/pages/DashboardPage.ts`
- `src/utils/UiActions.ts`

## Priority 2: Sensitive Data and Diagnostics

### 4. Prevent sensitive screenshots

**Gap:** Screenshots are captured after filling username and password fields. Passwords or authenticated content can appear in artifacts.

**Improvement:** Support action-level screenshot suppression and disable screenshots after sensitive actions by default.

**Acceptance criteria:**

- Filling password fields does not create a screenshot.
- Sensitive actions can explicitly opt out of capture.
- The framework can still capture safe checkpoints.
- CI artifacts do not contain passwords or unnecessary authenticated pages.

**Primary files:**

- `src/utils/UiActions.ts`
- `src/utils/step.ts`
- `src/pages/LoginPage.ts`
- `playwright.config.ts`

### 5. Use failure-focused Playwright artifacts

**Gap:** Screenshots, traces, and videos are enabled for every test, increasing runtime, storage, and exposure risk.

**Improvement:** Default to failure-focused collection and keep custom screenshots limited to safe checkpoints.

**Acceptance criteria:**

- Playwright screenshots use `only-on-failure` unless explicitly overridden.
- Traces use `retain-on-failure` or an equivalent controlled policy.
- Videos are retained only for failed tests.
- Artifact retention and ownership are documented.

**Primary files:**

- `playwright.config.ts`
- `.github/workflows/playwright.yml`
- `README.md`

## Priority 3: Testability and Maintainability

### 6. Add runtime validation for test data

**Gap:** Test-data JSON is only TypeScript-cast. Invalid shapes fail later with weak diagnostics.

**Improvement:** Validate test data at load time with a schema or explicit validation functions.

**Acceptance criteria:**

- Missing test-case files produce a clear error.
- Empty test cases are rejected.
- Credential variable names are validated for login cases.
- Expected dashboard and URL fields are validated when present.
- Errors identify the environment, test case, and invalid field.

**Primary files:**

- `src/utils/testData.ts`
- `test-data/testdata_dev.json`
- `test-data/testdata_uat.json`
- `test-data/testdata_prod.json`

### 7. Use configured expected URLs

**Gap:** `expectedUrl` exists in the test-data contract but is ignored. Dashboard validation uses only a broad `/dashboard/` pattern.

**Improvement:** Prefer the configured expected URL when present and retain a documented fallback only where intentional.

**Acceptance criteria:**

- `expectedUrl` is asserted when configured.
- URL assertion failures show the expected and actual URL.
- The fallback behavior is documented.

**Primary files:**

- `src/pages/DashboardPage.ts`
- `src/utils/testData.ts`
- `tests/dashboard/dashboard.spec.ts`

### 8. Complete logout verification and cleanup

**Gap:** Logout clicks are not followed by an assertion. The dashboard test leaves the session active.

**Improvement:** Make logout verify the login state and add cleanup for tests that create authenticated sessions.

**Acceptance criteria:**

- Logout verifies the login form or expected login URL.
- Dashboard tests do not leave an authenticated session unintentionally.
- Cleanup failures are reported without hiding the original test failure.

**Primary files:**

- `src/pages/DashboardPage.ts`
- `src/pages/LoginPage.ts`
- `tests/auth/login.spec.ts`
- `tests/dashboard/dashboard.spec.ts`

### 9. Standardize stable selectors

**Gap:** Some selectors depend on OrangeHRM CSS implementation classes.

**Improvement:** Prefer accessible roles and labels, then stable test IDs where the application supports them.

**Acceptance criteria:**

- CSS selectors are removed where an accessible locator is available.
- Required test IDs are documented when roles are insufficient.
- Selector failures provide page-object context.

**Primary files:**

- `src/pages/LoginPage.ts`
- `src/pages/DashboardPage.ts`

### 10. Expand the action wrapper deliberately

**Gap:** `UiActions` covers only a subset of common browser interactions.

**Improvement:** Add wrappers only for repeated project needs, with consistent waiting, logging, and screenshot policy.

**Candidate actions:**

- `hover`
- `waitForVisible`
- `selectOption`
- `uploadFile`
- `press`
- `getText`
- `isVisible`

**Acceptance criteria:**

- New actions follow the same error and capture policy.
- Sensitive actions can suppress artifacts.
- Direct page interactions remain allowed when a wrapper would reduce clarity.

**Primary files:**

- `src/utils/UiActions.ts`
- `src/pages/`

## Priority 4: Coverage and CI Quality

### 11. Add negative authentication coverage

Add tests for:

- Invalid username
- Invalid password
- Empty required fields
- Login error visibility and content
- Session expiration or unauthorized access
- Logout redirect and session invalidation

### 12. Add framework validation to CI

**Gap:** CI runs smoke tests but does not run typecheck or configuration/data validation independently.

**Improvement:** Add a fast validation job before browser execution.

**Acceptance criteria:**

- CI runs `npm ci`.
- CI runs `npm run typecheck`.
- CI validates environment and test-data contracts.
- Browser tests run only after static validation passes.
- Failure output identifies the failed validation stage.

**Primary files:**

- `.github/workflows/playwright.yml`
- `package.json`
- `tests/` or a dedicated validation test directory

### 13. Resolve the TypeScript toolchain mismatch

**Gap:** The npm compiler passes, but the VS Code language service reports `moduleResolution: "Node"` as obsolete.

**Improvement:** Align the TypeScript version used by VS Code and the project, then update the compiler option if required by that version.

**Acceptance criteria:**

- `npm run typecheck` passes.
- VS Code reports no TypeScript configuration error.
- CI uses the same TypeScript version as local development.

**Primary files:**

- `tsconfig.json`
- `package.json`
- `package-lock.json`

## Suggested Delivery Order

1. Add configuration and action-context fixtures.
2. Suppress sensitive screenshots and change artifacts to failure-focused capture.
3. Strengthen navigation, dashboard, and logout assertions.
4. Add runtime test-data validation.
5. Add negative authentication tests.
6. Add CI typecheck and validation stages.
7. Replace brittle selectors and expand the action wrapper only as needed.
8. Align the TypeScript editor and CI toolchain.

## Definition Of Done

The core framework improvement work is complete when:

- Configuration is loaded once per test context.
- All page objects share one test-scoped action context.
- Password and sensitive authenticated states are excluded from routine screenshots.
- Navigation and logout have explicit business-state assertions.
- Test data is validated before execution.
- Negative authentication coverage exists.
- CI runs static validation before browser tests.
- TypeScript diagnostics are clean in both npm and VS Code.
- The framework documentation reflects the implemented behavior.
