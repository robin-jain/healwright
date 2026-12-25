import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { LocatorRegistry } from '../locatorRegistry';
import { LocatorResolver } from '../locatorResolver';
import type { LocatorRegistryEntry, SelfHealingOptions } from '../types';

function primaryLocator(page: Page): Locator {
  return page.getByRole('button', { name: 'Save', exact: true });
}

async function captureConsoleInfo<T>(
  action: () => Promise<T>,
): Promise<{ result: T; messages: string[] }> {
  const originalInfo = console.info;
  const messages: string[] = [];
  console.info = (...values: unknown[]): void => {
    messages.push(values.map((value) => String(value)).join(' '));
  };
  try {
    return { result: await action(), messages };
  } finally {
    console.info = originalInfo;
  }
}

function registryEntry(key: string): LocatorRegistryEntry {
  return {
    key,
    primaryDescription: 'getByRole(button, name=Save)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: { role: 'button', accessibleName: 'Save' },
    actionable: true,
    candidates: [],
    updatedAt: new Date().toISOString(),
  };
}

const adaptive: SelfHealingOptions = { enabled: true, mode: 'adaptive' };
const predictive: SelfHealingOptions = { enabled: true, mode: 'predictive' };
const adaptivePredictive: SelfHealingOptions = {
  enabled: true,
  mode: 'adaptive-predictive',
};

test('adaptive mode stores only alternate locators for the same element', async ({ page }, testInfo) => {
  await page.setContent('<button data-testid="save-action">Save</button>');
  const registry = new LocatorRegistry(testInfo.outputPath('adaptive-registry.json'));
  await registry.upsert(registryEntry('SettingsPage.saveButton'));
  const resolver = new LocatorResolver(page, testInfo, adaptive, registry);

  await expect(await resolver.resolve('SettingsPage.saveButton', primaryLocator(page))).toBeVisible();

  const entry = await registry.get('SettingsPage.saveButton');
  expect(entry?.candidates).toContainEqual({ kind: 'testId', value: 'save-action' });
  expect(entry?.candidates.length).toBeLessThanOrEqual(3);
});

test('adaptive mode waits for a delayed primary before using learned candidates', async (
  { page },
  testInfo,
) => {
  await page.setContent('<button data-testid="save-action">Continue</button><main></main>');
  await page.evaluate(() => {
    window.setTimeout(() => {
      const button = document.createElement('button');
      button.dataset.testid = 'primary-action';
      button.textContent = 'Save';
      document.querySelector('main')?.append(button);
    }, 50);
  });
  const registry = new LocatorRegistry(testInfo.outputPath('delayed-registry.json'));
  await registry.upsert({
    ...registryEntry('SettingsPage.saveButton'),
    fingerprint: {
      role: 'button',
      accessibleName: 'Save',
      tagName: 'button',
      testId: 'save-action',
    },
    candidates: [{ kind: 'testId', value: 'save-action' }],
  });
  const resolver = new LocatorResolver(page, testInfo, adaptive, registry);

  await expect(await resolver.resolve('SettingsPage.saveButton', primaryLocator(page))).toHaveText(
    'Save',
  );
  expect(
    testInfo.attachments.some((attachment) => attachment.name.includes('adaptive-healing')),
  ).toBe(false);
  expect(await registry.get('SettingsPage.saveButton')).toBeDefined();
});

test('adaptive mode uses a learned candidate when the primary locator is broken', async (
  { page },
  testInfo,
) => {
  await page.setContent('<button data-testid="save-action">Continue</button>');
  const registry = new LocatorRegistry(testInfo.outputPath('adaptive-healing-registry.json'));
  await registry.upsert({
    key: 'SettingsPage.saveButton',
    primaryDescription: 'getByRole(button, name=Save)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: {
      role: 'button',
      accessibleName: 'Save',
      tagName: 'button',
      testId: 'save-action',
    },
    actionable: true,
    candidates: [{ kind: 'testId', value: 'save-action' }],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, adaptive, registry);

  const output = await captureConsoleInfo(() =>
    resolver.resolve('SettingsPage.saveButton', primaryLocator(page)),
  );
  await expect(output.result).toHaveText('Continue');
  expect(output.messages.join('\n')).toContain('5-second primary wait expired');
  expect(output.messages.join('\n')).toContain('SettingsPage.saveButton');
  expect(output.messages.join('\n')).toContain('getByRole');
  expect(output.messages.join('\n')).toContain('getByTestId("save-action")');
  expect(
    testInfo.attachments.some((attachment) => attachment.name.includes('adaptive-healing')),
  ).toBe(true);
  const summary = testInfo.attachments.find((attachment) =>
    attachment.name.includes('SELF-HEALED (Adaptive)'),
  );
  expect(summary?.name).toContain('getByTestId("save-action")');
  expect(summary?.contentType).toBe('text/html');
  expect(summary?.body?.toString()).toContain(
    'This test case has been healed using self-healing.',
  );
  expect(summary?.body?.toString()).toContain('<strong>Mode:</strong> Adaptive');
  expect(summary?.body?.toString()).toContain('getByTestId(&quot;save-action&quot;)');
  expect(testInfo.annotations).toContainEqual({
    type: 'self-healing',
    description:
      'This test case has been healed using self-healing. Mode: Adaptive. Locator used: getByTestId("save-action")',
  });
});

test('adaptive-predictive mode learns when the primary locator works', async ({ page }, testInfo) => {
  await page.setContent('<button data-testid="save-action">Save</button>');
  const registry = new LocatorRegistry(testInfo.outputPath('combined-learning-registry.json'));
  await registry.upsert(registryEntry('SettingsPage.saveButton'));
  const resolver = new LocatorResolver(page, testInfo, adaptivePredictive, registry);

  await expect(
    await resolver.resolve('SettingsPage.saveButton', primaryLocator(page)),
  ).toHaveText('Save');
  expect((await registry.get('SettingsPage.saveButton'))?.candidates).toContainEqual({
    kind: 'testId',
    value: 'save-action',
  });
  expect(
    testInfo.attachments.some((attachment) =>
      attachment.name.includes('adaptive-predictive-learning'),
    ),
  ).toBe(true);
});

test('adaptive-predictive mode falls back to key inference on its first run', async (
  { page },
  testInfo,
) => {
  await page.setContent(
    '<label for="username">Username</label><input id="username" data-target="runtime">',
  );
  const registry = new LocatorRegistry(testInfo.outputPath('combined-first-run-registry'));
  const resolver = new LocatorResolver(page, testInfo, adaptivePredictive, registry);
  const output = await captureConsoleInfo(() =>
    resolver.resolve(
      'LoginPage.usernameInput',
      page.getByRole('textbox', { name: /WRONG/i }),
    ),
  );

  await expect(output.result).toHaveAttribute('data-target', 'runtime');
  expect(output.messages.join('\n')).toContain('Adaptive-Predictive');
  expect(
    testInfo.attachments.some((attachment) =>
      attachment.name.includes('SELF-HEALED (Adaptive-Predictive)'),
    ),
  ).toBe(true);
  const healingEvent = testInfo.attachments.find(
    (attachment) =>
      attachment.name === 'alr-adaptive-predictive-healing-LoginPage.usernameInput',
  );
  expect(healingEvent?.contentType).toBe('application/json');
  const healingData = JSON.parse(healingEvent?.body?.toString() ?? '{}') as {
    key?: string;
    locatorExpression?: string;
  };
  expect(healingData.key).toBe('LoginPage.usernameInput');
  expect(healingData.locatorExpression).toBe(
    'this.page.getByRole("textbox", { name: /username/i })',
  );
  expect(await registry.get('LoginPage.usernameInput')).toBeUndefined();
});

test('adaptive-predictive mode uses runtime inference when learned candidates fail', async (
  { page },
  testInfo,
) => {
  await page.setContent(
    '<button data-testid="old-candidate">Old target</button><label for="username">Username</label><input id="username" data-target="runtime">',
  );
  const registry = new LocatorRegistry(testInfo.outputPath('combined-fallback-registry.json'));
  await registry.upsert({
    key: 'LoginPage.usernameInput',
    primaryDescription: 'getByRole(textbox, name=/WRONG/i)',
    fingerprint: { role: 'textbox', tagName: 'input', accessibleName: 'Username' },
    candidates: [{ kind: 'testId', value: 'old-candidate' }],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, adaptivePredictive, registry);
  const output = await captureConsoleInfo(() =>
    resolver.resolve(
      'LoginPage.usernameInput',
      page.getByRole('textbox', { name: /WRONG/i }),
    ),
  );

  await expect(output.result).toHaveAttribute('data-target', 'runtime');
  expect(output.messages.join('\n')).toContain('Learned candidates did not resolve');
  expect(
    testInfo.attachments.some((attachment) =>
      attachment.name.includes('SELF-HEALED (Adaptive-Predictive)'),
    ),
  ).toBe(true);
});

test('predictive mode uses a learned candidate and attaches a report event', async ({ page }, testInfo) => {
  await page.setContent('<button data-testid="save-action">Continue</button>');
  const registry = new LocatorRegistry(testInfo.outputPath('predictive-registry.json'));
  await registry.upsert({
    key: 'SettingsPage.saveButton',
    primaryDescription: 'getByRole(button, name=Save)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: {
      role: 'button',
      accessibleName: 'Save',
      tagName: 'button',
      testId: 'save-action',
    },
    actionable: true,
    candidates: [{ kind: 'testId', value: 'save-action' }],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await expect(await resolver.resolve('SettingsPage.saveButton', primaryLocator(page))).toHaveText(
    'Continue',
  );
  expect(testInfo.attachments.some((attachment) => attachment.name.includes('predictive-healing'))).toBe(
    true,
  );
  const summary = testInfo.attachments.find((attachment) =>
    attachment.name.includes('SELF-HEALED (Predictive)'),
  );
  expect(summary?.name).toContain('getByTestId("save-action")');
  expect(summary?.contentType).toBe('text/html');
  expect(summary?.body?.toString()).toContain('<strong>Mode:</strong> Predictive');
  expect(summary?.body?.toString()).toContain('getByTestId(&quot;save-action&quot;)');
  expect(testInfo.annotations).toContainEqual({
    type: 'self-healing',
    description:
      'This test case has been healed using self-healing. Mode: Predictive. Locator used: getByTestId("save-action")',
  });
});

test('healing report redacts the locator for sensitive definitions', async ({ page }, testInfo) => {
  await page.setContent('<button data-testid="private-action">Continue</button>');
  const registry = new LocatorRegistry(testInfo.outputPath('sensitive-healing-registry.json'));
  await registry.upsert({
    key: 'SettingsPage.privateButton',
    primaryDescription: 'getByRole(button, name=Private)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: {
      role: 'button',
      accessibleName: 'Private',
      tagName: 'button',
      testId: 'private-action',
    },
    sensitive: true,
    actionable: true,
    candidates: [{ kind: 'testId', value: 'private-action' }],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await resolver.resolve('SettingsPage.privateButton', primaryLocator(page));
  const healingEvent = testInfo.attachments.find(
    (attachment) => attachment.name === 'alr-predictive-healing-SettingsPage.privateButton',
  );
  const healingData = JSON.parse(healingEvent?.body?.toString() ?? '{}') as {
    id?: string;
    locatorExpression?: string;
    selectedCandidate?: string;
    sensitive?: boolean;
  };
  expect(healingData.locatorExpression).toBeUndefined();
  expect(healingData.selectedCandidate).toBe('[redacted]');
  expect(healingData.sensitive).toBe(true);
  expect(typeof healingData.id).toBe('string');
  const persistedEvent = await readFile(
    path.resolve(__dirname, '../locator-dashboard-data', `${healingData.id}.json`),
    'utf8',
  );
  expect(persistedEvent).not.toContain('private-action');

  const summary = testInfo.attachments.find((attachment) =>
    attachment.name.includes('SELF-HEALED (Predictive)'),
  );
  expect(summary?.name).toContain('[redacted]');
  expect(summary?.body?.toString()).toContain('<code>[redacted]</code>');
  expect(summary?.body?.toString()).not.toContain('private-action');
  expect(testInfo.annotations).toContainEqual({
    type: 'self-healing',
    description:
      'This test case has been healed using self-healing. Mode: Predictive. Locator used: [redacted]',
  });
});

test('predictive mode waits for a learned candidate that renders after resolution starts', async (
  { page },
  testInfo,
) => {
  await page.setContent('<main></main>');
  await page.evaluate(() => {
    window.setTimeout(() => {
      const button = document.createElement('button');
      button.dataset.testid = 'save-action';
      button.textContent = 'Continue';
      document.querySelector('main')?.append(button);
    }, 50);
  });
  const registry = new LocatorRegistry(testInfo.outputPath('delayed-predictive-registry.json'));
  await registry.upsert({
    key: 'SettingsPage.saveButton',
    primaryDescription: 'getByRole(button, name=Save)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: {
      role: 'button',
      accessibleName: 'Save',
      tagName: 'button',
      testId: 'save-action',
    },
    actionable: true,
    candidates: [{ kind: 'testId', value: 'save-action' }],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await expect(await resolver.resolve('SettingsPage.saveButton', primaryLocator(page))).toHaveText(
    'Continue',
  );
});

test('predictive mode waits for a primary locator when no learned alternatives exist', async (
  { page },
  testInfo,
) => {
  await page.setContent('<main></main>');
  await page.evaluate(() => {
    window.setTimeout(() => {
      const button = document.createElement('button');
      button.textContent = 'Save';
      document.querySelector('main')?.append(button);
    }, 50);
  });
  const registry = new LocatorRegistry(testInfo.outputPath('no-alternatives-registry.json'));
  await registry.upsert({
    key: 'SettingsPage.saveButton',
    primaryDescription: 'getByRole(button, name=Save)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: { role: 'button', accessibleName: 'Save', tagName: 'button' },
    actionable: true,
    candidates: [],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await expect(await resolver.resolve('SettingsPage.saveButton', primaryLocator(page))).toBeVisible();
});

test('predictive mode fails when a learned candidate is ambiguous', async ({ page }, testInfo) => {
  await page.setContent(
    '<button data-testid="save-action">Continue</button><button data-testid="save-action">Submit</button>',
  );
  const registry = new LocatorRegistry(testInfo.outputPath('ambiguous-registry.json'));
  await registry.upsert({
    key: 'SettingsPage.saveButton',
    primaryDescription: 'getByRole(button, name=Save)',
    primaryDescriptor: { kind: 'role', role: 'button', name: 'Save' },
    fingerprint: {
      role: 'button',
      accessibleName: 'Save',
      tagName: 'button',
      testId: 'save-action',
    },
    actionable: true,
    candidates: [{ kind: 'testId', value: 'save-action' }],
    updatedAt: new Date().toISOString(),
  });
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await expect(resolver.resolve('SettingsPage.saveButton', primaryLocator(page))).rejects.toThrow(
    'matched multiple elements',
  );
});

test('adaptive mode creates a page registry when none exists', async ({ page }, testInfo) => {
  await page.setContent(
    '<button data-testid="save-action" aria-label="Save">Save</button>',
  );
  const registryDirectory = testInfo.outputPath('first-run-registries');
  const registry = new LocatorRegistry(registryDirectory);
  const resolver = new LocatorResolver(page, testInfo, adaptive, registry);

  await expect(
    await resolver.resolve(
      'FirstRunPage.saveButton',
      page.getByRole('button', { name: 'Save', exact: true }),
    ),
  ).toHaveText('Save');

  const entry = await registry.get('FirstRunPage.saveButton');
  expect(entry?.fingerprint).toMatchObject({ role: 'button', accessibleName: 'Save' });
  expect(entry?.candidates).toContainEqual({ kind: 'testId', value: 'save-action' });
  expect(await readdir(registryDirectory)).toEqual(['FirstRunPage.json']);
});

test('registry preserves concurrent locator updates', async ({}, testInfo) => {
  const registryPath = testInfo.outputPath('concurrent-registry.json');
  const firstRegistry = new LocatorRegistry(registryPath);
  const secondRegistry = new LocatorRegistry(registryPath);
  const entry = (key: string): LocatorRegistryEntry => ({
    key,
    primaryDescription: 'getByRole(button, name=Save)',
    fingerprint: { role: 'button', tagName: 'button' },
    candidates: [],
    updatedAt: new Date().toISOString(),
  });

  await Promise.all([
    firstRegistry.upsert(entry('SettingsPage.saveButton')),
    secondRegistry.upsert(entry('ProfilePage.saveButton')),
  ]);

  expect(await firstRegistry.get('SettingsPage.saveButton')).toBeDefined();
  expect(await firstRegistry.get('ProfilePage.saveButton')).toBeDefined();
});

test('default registry stores entries in one JSON file per page', async ({}, testInfo) => {
  const registryDirectory = testInfo.outputPath('page-registries');
  const registry = new LocatorRegistry(registryDirectory);
  const entry = (key: string): LocatorRegistryEntry => ({
    key,
    primaryDescription: 'getByRole(button, name=Save)',
    fingerprint: { role: 'button', tagName: 'button' },
    candidates: [{ kind: 'testId', value: key }],
    updatedAt: new Date().toISOString(),
  });

  await Promise.all([
    registry.upsert(entry('LoginPage.saveButton')),
    registry.upsert(entry('DashboardPage.saveButton')),
  ]);

  const loginFile = path.join(registryDirectory, 'LoginPage.json');
  const dashboardFile = path.join(registryDirectory, 'DashboardPage.json');
  const loginRegistry = JSON.parse(await readFile(loginFile, 'utf8')) as {
    entries: Record<string, LocatorRegistryEntry>;
  };
  const dashboardRegistry = JSON.parse(await readFile(dashboardFile, 'utf8')) as {
    entries: Record<string, LocatorRegistryEntry>;
  };

  expect(Object.keys(loginRegistry.entries)).toEqual(['LoginPage.saveButton']);
  expect(Object.keys(dashboardRegistry.entries)).toEqual(['DashboardPage.saveButton']);
  expect((await readdir(registryDirectory)).sort()).toEqual(['DashboardPage.json', 'LoginPage.json']);
});

test('predictive mode infers a locator from its key without a registry', async (
  { page },
  testInfo,
) => {
  test.setTimeout(60_000);
  const registry = new LocatorRegistry(testInfo.outputPath('missing-predictive-registry'));
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);
  const cases = [
    ['<label for="username">Username</label><input id="username" data-target="label">', 'label'],
    ['<input placeholder="Username" data-target="placeholder">', 'placeholder'],
    ['<input name="username" data-target="name">', 'name'],
    ['<input id="username" data-target="id">', 'id'],
    ['<input aria-label="Username" data-target="aria-label">', 'aria-label'],
    ['<input data-testid="username-field" data-target="test-id">', 'test-id'],
    ['<input autocomplete="username" data-target="autocomplete">', 'autocomplete'],
    ['<input title="Username" data-target="title">', 'title'],
  ] as const;

  for (const [markup, expectedTarget] of cases) {
    await page.setContent(markup);
    const output = await captureConsoleInfo(() =>
      resolver.resolve(
        'LoginPage.usernameInput',
        page.getByRole('textbox', { name: /WRONG/i }),
      ),
    );
    await expect(output.result).toHaveAttribute('data-target', expectedTarget);
    expect(output.messages.join('\n')).toContain('5-second primary wait expired');
    expect(output.messages.join('\n')).toContain('LoginPage.usernameInput');
    expect(output.messages.join('\n')).toContain('WRONG');
    expect(output.messages.join('\n')).toContain('Candidates for key');
    expect(await registry.get('LoginPage.usernameInput')).toBeUndefined();
  }
});

test('predictive mode uses a delayed primary before runtime inference', async ({ page }, testInfo) => {
  await page.setContent('<main></main>');
  await page.evaluate(() => {
    window.setTimeout(() => {
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'Username');
      document.querySelector('main')?.append(input);
    }, 50);
  });
  const registry = new LocatorRegistry(testInfo.outputPath('delayed-primary-registry'));
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await expect(
    await resolver.resolve(
      'LoginPage.usernameInput',
      page.getByRole('textbox', { name: /username/i }),
    ),
  ).toBeVisible();
  expect(
    testInfo.attachments.some((attachment) => attachment.name.includes('predictive-healing')),
  ).toBe(false);
  expect(await registry.get('LoginPage.usernameInput')).toBeUndefined();
});

test('predictive mode rejects key-derived candidates that identify different elements', async (
  { page },
  testInfo,
) => {
  await page.setContent(
    '<input name="username" data-target="name"><input id="username" data-target="id">',
  );
  const registry = new LocatorRegistry(testInfo.outputPath('ambiguous-key-registry'));
  const resolver = new LocatorResolver(page, testInfo, predictive, registry);

  await expect(
    resolver.resolve(
      'LoginPage.usernameInput',
      page.getByRole('textbox', { name: /WRONG/i }),
    ),
  ).rejects.toThrow('identify different elements');
});
