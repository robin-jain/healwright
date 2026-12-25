# Locator Healing Strategy for Playwright

## 1. Purpose

Locator healing is the ability of an automation framework to recover when a locator no longer matches the application after a UI change.

Example:

```typescript
page.getByRole('button', { name: /login/i })
```

stops working because the button name changes to `Sign in`. A healing strategy may identify the new button using another trusted property, such as its label, test ID, nearby form context, or DOM structure.

The goal is not to hide application defects. The goal is to reduce maintenance caused by harmless locator changes while preserving test correctness.

## 2. Important Principle

Locator healing must never silently make a test pass against the wrong element.

A healed locator should be:

- Deterministic
- Explainable
- Logged
- Confidence-scored
- Reproducible
- Reviewable in CI
- Rejected when ambiguous

The safest policy is:

1. Use a strong primary locator.
2. Try explicitly approved fallback locators.
3. Heal automatically only when confidence is high and the candidate is unique.
4. Record the healed locator.
5. Fail when confidence is low or multiple candidates match.
6. Require human approval before permanently changing the source locator.

## 3. Current Framework Context

The current framework contains:

- `src/pages/LoginPage.ts`
- `src/pages/DashboardPage.ts`
- `src/utils/UiActions.ts`
- `src/fixtures/test.ts`
- `src/utils/step.ts`

Current page objects define locators directly:

```typescript
private readonly usernameInput = this.page.getByRole('textbox', { name: /username/i });
private readonly passwordInput = this.page.getByRole('textbox', { name: /password/i });
private readonly loginButton = this.page.getByRole('button', { name: /login/i });
```

`UiActions` receives an already-created Playwright `Locator`. Therefore, healing should be introduced at locator creation or through a locator factory. It should not be hidden inside a low-level `click()` method where the framework has insufficient semantic context.

## 4. Locator Strategy Options

### Option A: Strong Native Locators

Use Playwright's recommended locator priority:

1. `getByRole()` with an accessible name
2. `getByLabel()` for form controls
3. `getByPlaceholder()` when stable and meaningful
4. `getByText()` for user-visible text
5. `getByTestId()` for an agreed test contract
6. CSS or XPath only as a last resort

Examples:

```typescript
page.getByRole('button', { name: 'Login' });
page.getByLabel('Username');
page.getByLabel('Password');
page.getByTestId('user-menu');
```

This is the first and most important form of locator healing because it prevents unnecessary breakage before fallback logic is needed.

### Option B: Approved Fallback Chains

Define an ordered list of known locator alternatives.

```typescript
const loginButton = resilientLocator(page, {
  name: 'loginButton',
  candidates: [
    { kind: 'role', role: 'button', name: /login|sign in/i },
    { kind: 'testId', value: 'login-button' },
    { kind: 'text', value: /login|sign in/i },
    { kind: 'css', value: 'button[type="submit"]' },
  ],
});
```

Advantages:

- Simple to understand
- Deterministic
- Easy to test
- No external AI service
- Low runtime overhead

Disadvantages:

- Fallbacks must be maintained manually
- Poor fallback ordering can select the wrong element
- A fallback can hide a real UI regression if not logged

Recommended use: the default strategy for this framework.

### Option C: Semantic Locator Factory

Create one framework service that builds locators consistently.

```typescript
import type { Locator, Page } from '@playwright/test';

export interface LocatorCandidate {
  name: string;
  resolve: (page: Page) => Locator;
}

export function createSemanticLocator(
  page: Page,
  candidates: LocatorCandidate[],
): Locator {
  for (const candidate of candidates) {
    const locator = candidate.resolve(page);
    if (locator.count().then) {
      return locator;
    }
  }

  throw new Error('No locator candidate matched');
}
```

The example above is intentionally incomplete because locator discovery is asynchronous. A production implementation should resolve candidates through an async method and verify uniqueness before returning one.

A better contract is:

```typescript
export interface ResilientLocator {
  name: string;
  primary: () => Locator;
  fallbacks: Array<{
    name: string;
    locator: () => Locator;
  }>;
}
```

Page objects then describe intent rather than implementation details:

```typescript
this.loginButton = this.locators.resolve({
  name: 'loginButton',
  primary: () => page.getByRole('button', { name: /login/i }),
  fallbacks: [
    {
      name: 'signInButton',
      locator: () => page.getByRole('button', { name: /sign in/i }),
    },
    {
      name: 'loginTestId',
      locator: () => page.getByTestId('login-button'),
    },
  ],
});
```

### Option D: Test IDs as a UI Contract

Add stable test IDs to the application:

```html
<button data-testid="login-button">Login</button>
```

Use them in Playwright:

```typescript
page.getByTestId('login-button');
```

Advantages:

- Very stable
- Explicit contract between application and test team
- Independent of styling and visible text
- Easy to review

Disadvantages:

- Requires application changes
- Test IDs must be governed and maintained
- Poorly designed IDs can expose implementation details

Recommended naming:

```text
login-username
login-password
login-submit
user-menu
logout-action
page-dashboard
```

Avoid generated IDs, random values, CSS class names, and IDs tied to visual layout.

### Option E: DOM and Attribute Similarity Scoring

When approved fallbacks fail, inspect candidate elements and score them against the original locator's intent.

Possible signals:

| Signal | Example | Suggested weight |
|---|---|---:|
| Same accessible role | `button` remains `button` | 30 |
| Same accessible name | `Login` or `Sign in` | 25 |
| Same test ID family | `login-button` | 25 |
| Same input type | `password` | 20 |
| Same label association | `Password` label | 20 |
| Same form or container | Login form | 15 |
| Same tag name | `button` | 10 |
| Similar nearby text | `Login` near input | 10 |
| Same relative position | First submit control | 5 |

Example scoring model:

```typescript
interface CandidateScore {
  locator: Locator;
  score: number;
  reasons: string[];
}

function scoreCandidate(candidate: CandidateMetadata, target: TargetMetadata): CandidateScore {
  let score = 0;
  const reasons: string[] = [];

  if (candidate.role === target.role) {
    score += 30;
    reasons.push('same role');
  }

  if (candidate.accessibleName && target.accessibleName) {
    if (candidate.accessibleName.toLowerCase().includes(target.accessibleName.toLowerCase())) {
      score += 25;
      reasons.push('similar accessible name');
    }
  }

  if (candidate.testId === target.testId) {
    score += 25;
    reasons.push('same test id');
  }

  if (candidate.container === target.container) {
    score += 15;
    reasons.push('same container');
  }

  return { locator: candidate.locator, score, reasons };
}
```

Rules for scoring:

- Never choose a candidate below a minimum score.
- Require a unique top candidate.
- Require a meaningful margin over the second-best candidate.
- Log all scores and reasons.
- Do not permanently update source code automatically.

Example thresholds:

```text
90-100: automatic use allowed
75-89: use only in local or non-blocking healing mode
below 75: fail and request maintenance
```

The exact thresholds must be calibrated with real application changes.

### Option F: Snapshot-Based Healing

Capture a small semantic snapshot when a locator is created or when a test passes:

```json
{
  "name": "loginButton",
  "role": "button",
  "accessibleName": "Login",
  "testId": "login-button",
  "tag": "button",
  "type": "submit",
  "container": "login-form"
}
```

On failure:

1. Capture the current DOM metadata.
2. Compare it with the stored snapshot.
3. Generate candidate locators.
4. Score candidates.
5. Use or reject the candidate according to confidence rules.

Do not store full HTML unless required. Full snapshots can contain credentials, tokens, personal information, and large amounts of irrelevant markup.

Prefer a redacted semantic snapshot containing only:

- Role
- Accessible name
- Label
- Test ID
- Tag name
- Input type
- Stable attributes
- Parent semantic context
- Relative position

### Option G: Self-Healing Libraries

Some commercial and open-source tools provide locator healing through DOM analysis, selector history, or AI models.

Evaluate a library against these requirements:

- Playwright and TypeScript support
- No uncontrolled mutation of test source
- Local or approved data processing
- Confidence scores
- Healing audit trail
- Candidate explanation
- Failure when ambiguous
- CI integration
- Artifact redaction
- Version compatibility with Playwright
- Licensing and data-retention terms

Potential categories include:

- Selector fallback libraries
- Record-and-replay tools
- Visual regression platforms with element identification
- Commercial AI test maintenance platforms
- Internal DOM similarity services

A library should not be adopted only because it makes the test count pass. Validate whether it preserves semantic correctness.

### Option H: AI or LLM-Assisted Healing

An AI service can inspect a failed locator, the current page structure, test intent, and historical evidence to suggest a replacement.

Useful inputs:

- Locator name, such as `loginButton`
- Page object method, such as `login()`
- Original locator definition
- Current candidate elements
- Accessible roles and names
- Relevant DOM context
- Recent successful locator history
- Failure message
- Screenshot or trace, if approved

The model should return structured data:

```json
{
  "status": "candidate",
  "locator": "getByRole('button', { name: /sign in/i })",
  "confidence": 0.94,
  "reason": "Unique submit button in the login form",
  "requiresApproval": true
}
```

AI healing must be suggestion-first:

1. Generate a candidate.
2. Validate it in the current browser state.
3. Confirm uniqueness.
4. Execute the action only if policy allows.
5. Attach the suggestion to the test report.
6. Open a maintenance task or pull request.
7. Never silently rewrite the source locator in CI.

AI risks:

- Non-deterministic suggestions
- Incorrect but plausible element selection
- Sensitive data leaving the test environment
- Prompt injection through page content
- Hidden test weakness
- Difficulty reproducing a healed run
- Cost and latency

Recommended policy: use AI to suggest locator updates, not to silently control production test execution.

### Option I: Recording and Replay

Use Playwright code generation or a browser recorder to rediscover a locator after a UI change.

Useful for:

- Initial test authoring
- Investigating a failed locator
- Comparing old and new markup
- Generating candidate selectors

Not sufficient as a healing strategy by itself because generated selectors may be overly specific or rely on unstable CSS paths.

Always review generated locators and simplify them to semantic locators.

### Option J: Visual or Coordinate-Based Recovery

Visual recognition can identify a button by appearance or screen location.

Use only for cases where semantic locators are impossible, such as:

- Canvas controls
- Legacy desktop-like widgets
- Remote applications with inaccessible markup
- Image-based controls

Risks:

- Viewport dependency
- Browser and OS differences
- Localization problems
- Zoom and scaling differences
- False positives
- Accessibility blindness

Coordinates should not be used for standard HTML forms such as the current login page.

## 5. Recommended Architecture for This Repository

Use a layered approach:

```text
Page Object intent
        |
Resilient locator definition
        |
Approved fallback resolver
        |
Playwright Locator
        |
UiActions execution
        |
Healing telemetry and report attachment
```

### Locator Definition Layer

Keep the self-healing implementation and registry under `alr/`:

```text
alr/locatorResolver.ts
alr/locatorRegistry.ts
alr/locator-registry/
  LoginPage.json
  DashboardPage.json
```

Responsibilities:

- Define candidate locator types
- Resolve the primary locator
- Check candidate uniqueness
- Resolve approved fallbacks
- Produce healing metadata
- Reject ambiguous matches

### Page Object Layer

Page objects keep only the primary Playwright locators. The page-specific JSON registry stores each locator's key, description, fingerprint, behavior flags, and learned fallback candidates.

```typescript
export class DashboardPage extends BasePage {
  private readonly dashboardHeading = this.page.getByRole('heading', { name: /dashboard/i });

  async expectLoaded(): Promise<void> {
    const heading = await this.locatorResolver.resolve(
      'DashboardPage.dashboardHeading',
      this.dashboardHeading,
    );
    await expect(heading).toHaveText('Dashboard');
  }
}
```

The resolver uses the key to load metadata from `alr/locator-registry/DashboardPage.json`. JSON stores serializable selector descriptors, not live Playwright `Locator` objects.

### UiActions Layer

`UiActions` should remain responsible for:

- Clicking or filling the resolved locator
- Consistent timeout behavior
- Safe screenshot policy
- Action labels
- Test step integration
- Healing telemetry attachment

It should not invent a new locator from a generic click failure unless it has access to the semantic locator definition.

### Fixture Layer

Expose the self-healing configuration through a worker-scoped fixture and create a resolver for each page object:

```typescript
export type FrameworkFixtures = {
  loginPage: LoginPage;
  dashboardPage: DashboardPage;
};
```

Page objects pass a stable locator key and its primary `Locator` to the `alr/` resolver immediately before use. Fingerprints, actionability, sensitivity, descriptions, and learned candidates come from the corresponding page JSON file.

## 6. Resolver Contract

Page objects call `resolve(key, primaryLocator)`. The resolver loads metadata from the page-specific JSON file, checks the primary locator, and only then considers learned fallback candidates. JSON stores selector descriptors and metadata; the resolver constructs Playwright locators from those descriptors at runtime.

The resolver must:

- Fail explicitly when the page registry has no metadata for the key.
- Require a unique, visible, fingerprint-compatible fallback.
- Respect the registry's `actionable` and `sensitive` flags.
- Attach a healing event only when a fallback is actually selected.
- Preserve each primary locator in its page object as the first-choice locator.

## 7. Locator Candidate Rules

Every fallback should be reviewed against these rules:

### Good candidates

```typescript
page.getByRole('button', { name: /login|sign in/i });
page.getByLabel('Username');
page.getByTestId('login-username');
page.locator('form[aria-label="Login"] input[name="username"]');
```

### Weak candidates

```typescript
page.locator('div:nth-child(3) > button');
page.locator('.oxd-button--main');
page.locator('xpath=//div[4]/button');
page.locator('button').nth(2);
```

Weak candidates may be used only as last-resort candidates with a low-confidence or diagnostic-only policy.

## 8. Healing Decision Flow

```text
Action requests locator
        |
Try primary semantic locator
        |
Unique match? ---- yes ---- Execute action
        |
        no
        |
Try approved fallback chain
        |
Exactly one safe match?
        |                  \
       yes                  no
        |                    |
Record healing event       Try scored recovery only if enabled
Execute action             |
                           |
                 High confidence and unique?
                           |              \
                          yes              no
                           |                |
                 Record candidate         Fail with diagnostics
                 Execute if policy allows
```

## 9. Healing Modes

### Strict Mode

- Primary locator only
- Fallbacks disabled
- Best for release validation and sensitive flows
- Fails immediately when the locator changes

### Approved Fallback Mode

- Primary locator first
- Explicit fallback candidates allowed
- Recommended default for local development and normal CI
- Every fallback use is reported

### Suggestion Mode

- Detects likely replacements
- Does not use them to continue the test
- Attaches candidates and scores to the report
- Best for pull requests and locator maintenance

### Controlled Automatic Mode

- Uses only high-confidence, unique candidates
- Requires feature flag
- Must be disabled for sensitive or production workflows
- Always records the exact candidate and evidence

### Adaptive Learning Mode

- First resolves the primary locator.
- If the primary is missing, waits up to five seconds for it to become visible before trying learned candidates; logs the locator key, primary selector, and learned candidates to the console (redacting sensitive values).
- If the page registry or locator entry does not exist, bootstraps it after the primary resolves successfully.
- When the primary is unique and visible, discovers up to three alternative locators.
- Stores only alternatives that resolve uniquely to the same DOM element, together with a sanitized fingerprint.
- Does not replace a failing primary locator.

### Predictive Healing Mode

- Tries the primary locator first.
- If the primary is missing or hidden, waits up to five seconds for it to become visible; logs the locator key and primary selector before fallback discovery, then logs candidate selectors (redacting sensitive values).
- If the primary fails, tries saved candidates when available and independently derives runtime candidates from the stable key and live DOM.
- Runtime discovery checks accessible roles/names, associated labels, placeholders, and matching `name`, `id`, `aria-label`, `data-testid`, `autocomplete`, and `title` attributes.
- Does not require an Adaptive run or a page registry; runtime-inferred candidates are not written to JSON.
- Uses a fallback only when it uniquely identifies a visible, enabled element (and an editable textbox); fails on ambiguity or when no candidate can be verified.

### Adaptive-Predictive Mode

- Independently selectable from Adaptive and Predictive; existing modes keep their behavior.
- Learns and saves verified candidates when the primary locator works.
- If the primary remains missing after the five-second wait, tries learned candidates first.
- If no learned candidates exist or all are unusable, falls back to Predictive's key-based DOM inference.
- Does not continue after ambiguous candidate matches; ambiguity still fails rather than guessing.
- Reports successful healing as `Adaptive-Predictive`.

### AI-Assisted Review Mode

- Sends redacted metadata to an approved service
- Produces a proposed locator change
- Never changes source code automatically
- Requires human review

## 10. Confidence and Ambiguity Policy

A locator must not be healed when:

- More than one candidate matches
- The candidate is hidden or disabled
- The candidate is outside the expected page context
- The candidate changes the semantic action
- The score is below the configured threshold
- The candidate relies only on coordinates
- The candidate contains sensitive or dynamic values

Example policy:

```text
Primary locator: always allowed when unique
Approved fallback: allowed when unique
Scored candidate >= 90: allowed only in approved automatic mode
Scored candidate 75-89: report suggestion, do not execute in CI
Scored candidate < 75: fail
Multiple top candidates: fail
```

## 11. Telemetry and Reporting

Every healed locator should produce a structured event containing:

- Test title
- Environment
- Page object
- Locator name
- Primary locator identity
- Selected fallback identity
- Confidence score
- Reason for selection
- Number of matching elements
- URL without credentials or tokens
- Timestamp
- Framework version

Example:

```json
{
  "test": "user can log in",
  "pageObject": "LoginPage",
  "locatorName": "loginButton",
  "primary": "role=button[name=/login/i]",
  "selected": "role=button[name=/sign in/i]",
  "confidence": 1,
  "reason": "approved fallback matched exactly one element",
  "mode": "approved-fallback",
  "environment": "dev"
}
```

Do not record:

- Passwords
- Access tokens
- Cookies
- Full authenticated HTML
- Unredacted request headers
- Personal data that is not necessary for diagnosis

Recommended report attachments:

- JSON healing event
- Clearly named report attachment showing the healing mode and exact selected locator, plus a bold green HTML summary with the test title and locator key.
- Playwright test annotation containing the healing mode and selected locator so it is visible in test result details.
- Redact the selected locator and primary description for sensitive locator definitions.
- Sanitized candidate summary
- Optional screenshot only when the page is safe
- Locator maintenance suggestion

## 12. Sensitive Actions

The current framework captures screenshots after `fill()` actions. Password entry must not trigger a routine screenshot.

Use an explicit sensitivity option:

```typescript
await this.uiActions.fill(
  this.passwordInput,
  password,
  'Fill password',
  { sensitive: true },
);
```

Possible policy:

- Never capture after password input
- Never attach full DOM after authentication
- Redact URLs containing tokens
- Use failure-only traces and videos
- Allow safe checkpoints after login only when approved

Locator healing must follow the same rules. Do not send password fields or authenticated page content to an external AI service.

## 13. Testing the Healing Layer

### Unit Tests

Test the resolver without a real browser where possible:

- Primary candidate is selected
- First fallback is selected when primary is absent
- Ambiguous candidate fails
- Zero candidates fail with useful diagnostics
- Sensitive locators do not create screenshots
- Confidence thresholds are enforced
- Healing events contain no secrets

### Browser Integration Tests

Use a small fixture page or controlled test route to simulate:

- Login button text changing from `Login` to `Sign in`
- A changed test ID
- Duplicate buttons
- Hidden duplicate controls
- A changed container
- Multiple plausible candidates

### Contract Tests

If application code can be tested in a shared environment, verify that required test IDs, labels, roles, and accessible names exist.

Example contract assertions:

```typescript
await expect(page.getByTestId('login-username')).toBeVisible();
await expect(page.getByTestId('login-password')).toBeVisible();
await expect(page.getByTestId('login-submit')).toBeEnabled();
```

### Regression Tests

Keep a test that proves a healed run is still semantically correct. A test passing after selecting the wrong button is a failure of the healing system, even if the command completed.

## 14. CI Strategy

Recommended CI behavior:

### Pull Requests

- Run strict mode or approved fallback mode
- Report healing events as warnings
- Do not silently rewrite source locators
- Fail when ambiguity is detected
- Upload sanitized diagnostics only

### Main Branch

- Run approved fallback mode
- Track healing frequency
- Fail if healing frequency increases unexpectedly
- Open maintenance work for every recurring healed locator

### Scheduled Maintenance

- Run suggestion mode against representative environments
- Review locator drift
- Remove obsolete fallbacks
- Promote stable application test IDs
- Update Page Objects through reviewed pull requests

### Release Validation

- Use strict mode where possible
- Treat any healing as a maintenance signal
- Do not use AI-generated selectors without review

## 15. Rollout Plan

### Phase 1: Improve Locator Quality

- Replace brittle CSS selectors with roles, labels, and test IDs
- Add stable application test IDs where necessary
- Document locator naming rules
- Add negative and ambiguity tests

### Phase 2: Add Approved Fallbacks

- Create a locator resolver
- Add explicit fallbacks to login and dashboard controls
- Emit healing telemetry
- Keep fallback use visible in reports

### Phase 3: Add Suggestion Mode

- Capture sanitized failure metadata
- Score candidate elements
- Attach suggestions to reports
- Do not use suggestions to continue CI runs

### Phase 4: Add Controlled Scoring

- Enable high-confidence candidates only in selected environments
- Require uniqueness and semantic context
- Track false-healing incidents
- Provide a feature flag for immediate disablement

### Phase 5: Evaluate AI Assistance

- Compare an approved service against deterministic healing
- Redact page content before transmission
- Require structured output and confidence
- Keep human approval for source changes

## 16. Tradeoff Matrix

| Strategy | Reliability | Complexity | Runtime cost | Risk of wrong element | Recommended use |
|---|---:|---:|---:|---:|---|
| Strong semantic locators | High | Low | Low | Low | Always |
| Stable test IDs | Very high | Low to medium | Low | Low | Preferred application contract |
| Approved fallback chain | High | Medium | Low | Low to medium | Recommended default |
| Semantic locator factory | High | Medium | Low | Low | Recommended architecture |
| DOM similarity scoring | Medium | High | Medium | Medium | Suggestion mode first |
| Visual matching | Low to medium | High | High | High | Canvas/legacy UI only |
| Commercial healing tool | Variable | Medium | Medium to high | Variable | Evaluate carefully |
| AI/LLM healing | Variable | High | High | High | Human-reviewed suggestions |
| Coordinate recovery | Low | Low | Low | Very high | Avoid for HTML UI |

## 17. Recommended Solution for This Framework

Implement the following combination:

1. Use accessible Playwright locators as the primary strategy.
2. Add stable application test IDs for critical controls.
3. Keep the resolver, versioned JSON registry, and candidate logic under `alr/`; make only the thin page-object/fixture integration changes needed to use it.
4. Define explicit fallback chains in page objects.
5. Require exactly one matching element.
6. Record every fallback use as a report attachment.
7. Control healing with `use.selfHealing.enabled` and `use.selfHealing.mode` in `playwright.config.ts`.
8. Prevent healing diagnostics from containing passwords or authenticated page data.
9. Add integration tests for locator drift and ambiguity.
10. Use DOM scoring only as a suggestion mechanism initially.
11. Use AI only for reviewed locator recommendations.
12. Never silently modify source code or silently accept an ambiguous match.

For the current framework, start with `LoginPage` and `DashboardPage`:

- `usernameInput`: prefer `getByLabel('Username')`, then approved test ID
- `passwordInput`: prefer `getByLabel('Password')`, then approved test ID
- `loginButton`: prefer role/name, then `login-submit` test ID, then a scoped submit button
- `userMenu`: replace CSS class with role or stable test ID
- `logoutLink`: retain role-based locator and add a tested fallback only if needed

## 18. Definition of Done

The locator healing implementation is complete when:

- Primary locators are semantic and stable.
- Approved fallback chains are explicit and page-specific.
- Locator resolution is test-scoped.
- Ambiguous matches fail instead of guessing.
- Healing events appear in reports.
- Sensitive values are excluded from diagnostics.
- Healing modes can be changed by configuration.
- Unit and browser integration tests cover fallback and ambiguity behavior.
- CI treats healing as visible maintenance telemetry.
- Source locator changes require code review.
- The team can disable healing immediately with a configuration switch.



i want you plan for self healing concept where 


 

for first it check if given locator is working or not if its working the 

logic one : 

selfhealing : adiptive mode 
each working locator find the possible 3 best candidate at run time make sure its working and one fingureprint in new json file and it has to be control from playwrigtconfig file one paratement selfhealing true and false 

logic two : 
selfhealing : PRedictive mode 
if given locator is not working the based on key exapmle  dashboardHeading  create new
locator and utilize 

all new locator should be in json and all code should be under alr folder

should be added in report as well if healing is done

