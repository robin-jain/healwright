import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { errors, type Locator, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';
import { LocatorRegistry } from './locatorRegistry';
import type {
  LocatorCandidate,
  LocatorFingerprint,
  LocatorRegistryEntry,
  LocatorRole,
  SelfHealingMode,
  SelfHealingOptions,
} from './types';

interface ElementMetadata {
  tagName: string;
  role?: LocatorRole;
  accessibleName?: string;
  sensitive: boolean;
  id?: string;
  testId?: string;
  name?: string;
  placeholder?: string;
  label?: string;
  ariaLabel?: string;
}

interface RuntimeLocatorCandidate {
  locator: Locator;
  description: string;
  expression: string;
  expectedRole?: LocatorRole;
  registryCandidate?: LocatorCandidate;
}

type LocatorStatus = 'ready' | 'missing' | 'hidden' | 'disabled' | 'ambiguous';

const locatorResolutionWaitTimeoutMs = 5_000;

const supportedRoles = new Set<string>([
  'button',
  'checkbox',
  'combobox',
  'heading',
  'link',
  'menuitem',
  'radio',
  'tab',
  'textbox',
]);

function isLocatorRole(value: string): value is LocatorRole {
  return supportedRoles.has(value);
}

function candidateKey(candidate: LocatorCandidate): string {
  return JSON.stringify(candidate);
}

function addCandidate(
  candidates: LocatorCandidate[],
  candidate: LocatorCandidate | undefined,
  primaryDescriptor?: LocatorCandidate,
): void {
  if (
    candidate === undefined ||
    (primaryDescriptor !== undefined && candidateKey(candidate) === candidateKey(primaryDescriptor)) ||
    candidates.some((existing) => candidateKey(existing) === candidateKey(candidate))
  ) {
    return;
  }
  candidates.push(candidate);
}

function candidatesFromFingerprint(
  fingerprint: LocatorFingerprint,
  primaryDescriptor?: LocatorCandidate,
): LocatorCandidate[] {
  const candidates: LocatorCandidate[] = [];

  if (fingerprint.testId) {
    addCandidate(candidates, { kind: 'testId', value: fingerprint.testId }, primaryDescriptor);
  }
  if (fingerprint.label) {
    addCandidate(candidates, { kind: 'label', value: fingerprint.label }, primaryDescriptor);
  }
  if (fingerprint.ariaLabel && fingerprint.role) {
    addCandidate(
      candidates,
      { kind: 'role', role: fingerprint.role, name: fingerprint.ariaLabel },
      primaryDescriptor,
    );
  }
  if (fingerprint.placeholder) {
    addCandidate(
      candidates,
      { kind: 'placeholder', value: fingerprint.placeholder },
      primaryDescriptor,
    );
  }
  if (fingerprint.name) {
    if (!/[\u0000-\u001f\u007f]/.test(fingerprint.name)) {
      addCandidate(
        candidates,
        { kind: 'attribute', attribute: 'name', value: fingerprint.name },
        primaryDescriptor,
      );
    }
  }
  if (fingerprint.id) {
    if (!/[\u0000-\u001f\u007f]/.test(fingerprint.id)) {
      addCandidate(
        candidates,
        { kind: 'attribute', attribute: 'id', value: fingerprint.id },
        primaryDescriptor,
      );
    }
  }
  if (fingerprint.role && fingerprint.accessibleName) {
    addCandidate(
      candidates,
      { kind: 'role', role: fingerprint.role, name: fingerprint.accessibleName },
      primaryDescriptor,
    );
  }
  if (fingerprint.accessibleName) {
    addCandidate(candidates, { kind: 'text', value: fingerprint.accessibleName }, primaryDescriptor);
  }

  return candidates.slice(0, 3);
}

function cssString(value: string): string {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Cannot create a locator candidate from an attribute containing control characters');
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function toLocator(page: Page, candidate: LocatorCandidate): Locator {
  switch (candidate.kind) {
    case 'role':
      return page.getByRole(candidate.role, { name: candidate.name, exact: true });
    case 'label':
      return page.getByLabel(candidate.value, { exact: true });
    case 'placeholder':
      return page.getByPlaceholder(candidate.value, { exact: true });
    case 'testId':
      return page.getByTestId(candidate.value);
    case 'text':
      return page.getByText(candidate.value, { exact: true });
    case 'attribute':
      return page.locator(`[${candidate.attribute}=${cssString(candidate.value)}]`);
  }
}

async function inspect(locator: Locator, actionable: boolean): Promise<LocatorStatus> {
  const count = await locator.count();
  if (count === 0) {
    return 'missing';
  }
  if (count > 1) {
    return 'ambiguous';
  }
  if (!(await locator.isVisible())) {
    return 'hidden';
  }
  if (actionable && !(await locator.isEnabled())) {
    return 'disabled';
  }
  return 'ready';
}

async function readMetadata(
  locator: Locator,
  fingerprint: LocatorFingerprint,
): Promise<ElementMetadata> {
  const observed = await locator.evaluate((element) => {
    const htmlElement = element as HTMLElement;
    const tagName = htmlElement.tagName.toLowerCase();
    const formControl =
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
        ? element
        : undefined;
    const labels = formControl?.labels
      ? Array.from(formControl.labels, (label) => label.textContent?.trim() ?? '').filter(Boolean)
      : [];
    const input = element instanceof HTMLInputElement ? element : undefined;
    const explicitRole = htmlElement.getAttribute('role') ?? undefined;
    const accessibleName =
      htmlElement.getAttribute('aria-label')?.trim() ||
      labels[0] ||
      htmlElement.getAttribute('alt')?.trim() ||
      htmlElement.getAttribute('title')?.trim() ||
      htmlElement.textContent?.trim() ||
      undefined;

    return {
      tagName,
      role: explicitRole ??
        (tagName === 'button' ? 'button' :
          tagName === 'textarea' ? 'textbox' :
            tagName === 'select' ? 'combobox' :
              /^h[1-6]$/.test(tagName) ? 'heading' :
                tagName === 'a' ? 'link' :
                  tagName === 'input' && input?.type === 'checkbox' ? 'checkbox' :
                    tagName === 'input' && input?.type === 'radio' ? 'radio' :
                      tagName === 'input' && (input?.type === 'button' || input?.type === 'submit') ? 'button' :
                        tagName === 'input' ? 'textbox' : undefined),
      accessibleName,
      sensitive: input?.type.toLowerCase() === 'password',
      id: htmlElement.getAttribute('id') ?? undefined,
      testId: htmlElement.getAttribute('data-testid') ?? undefined,
      name: htmlElement.getAttribute('name') ?? undefined,
      placeholder: htmlElement.getAttribute('placeholder') ?? undefined,
      label: labels[0],
      ariaLabel: htmlElement.getAttribute('aria-label') ?? undefined,
    };
  });

  const role =
    observed.role === undefined
      ? fingerprint.role
      : isLocatorRole(observed.role)
        ? observed.role
        : undefined;

  return {
    ...observed,
    role,
  };
}

function fingerprintMatches(
  expected: LocatorFingerprint,
  actual: ElementMetadata,
  candidate: LocatorCandidate,
): boolean {
  if (expected.tagName && expected.tagName !== actual.tagName) {
    return false;
  }
  if (expected.role && actual.role && expected.role !== actual.role) {
    return false;
  }

  switch (candidate.kind) {
    case 'role':
      return candidate.role === actual.role;
    case 'label':
      return candidate.value === actual.label;
    case 'placeholder':
      return candidate.value === actual.placeholder;
    case 'testId':
      return candidate.value === actual.testId;
    case 'attribute':
      return candidate.value === actual[candidate.attribute];
    case 'text':
      return true;
  }
}

async function refersToSameElement(primary: Locator, candidate: Locator): Promise<boolean> {
  const primaryHandle = await primary.elementHandle();
  if (!primaryHandle) {
    return false;
  }

  try {
    return await candidate.evaluate((element, target) => element === target, primaryHandle);
  } finally {
    await primaryHandle.dispose();
  }
}

function createFingerprint(
  entry: LocatorRegistryEntry,
  metadata: ElementMetadata,
): LocatorFingerprint {
  return {
    ...entry.fingerprint,
    role: metadata.role ?? entry.fingerprint.role,
    accessibleName: metadata.accessibleName ?? entry.fingerprint.accessibleName,
    tagName: metadata.tagName,
    id: metadata.id,
    testId: metadata.testId,
    name: metadata.name,
    placeholder: metadata.placeholder,
    label: metadata.label,
    ariaLabel: metadata.ariaLabel,
  };
}

function candidateLabel(candidate: LocatorCandidate): string {
  return `${candidate.kind} candidate`;
}

function candidateDescription(candidate: LocatorCandidate): string {
  switch (candidate.kind) {
    case 'role':
      return `getByRole(${JSON.stringify(candidate.role)}, { name: ${JSON.stringify(candidate.name)}, exact: true })`;
    case 'label':
      return `getByLabel(${JSON.stringify(candidate.value)}, { exact: true })`;
    case 'placeholder':
      return `getByPlaceholder(${JSON.stringify(candidate.value)}, { exact: true })`;
    case 'testId':
      return `getByTestId(${JSON.stringify(candidate.value)})`;
    case 'text':
      return `getByText(${JSON.stringify(candidate.value)}, { exact: true })`;
    case 'attribute':
      return `locator(${JSON.stringify(`[${candidate.attribute}=${cssString(candidate.value)}]`)})`;
  }
}

function candidateExpression(candidate: LocatorCandidate): string {
  return `this.page.${candidateDescription(candidate)}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function keyTokens(key: string): string[] {
  const ignored = new Set([
    'button',
    'control',
    'element',
    'field',
    'input',
    'item',
    'locator',
    'page',
    'textbox',
  ]);
  const identifier = key.slice(key.lastIndexOf('.') + 1);
  return [
    ...new Set(
      identifier
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((token) => token && !ignored.has(token)),
    ),
  ];
}

function roleFromKey(key: string): LocatorRole | undefined {
  const identifier = key.slice(key.lastIndexOf('.') + 1).toLowerCase();
  if (/(button|submit|action)$/.test(identifier)) {
    return 'button';
  }
  if (/(username|password|email|search|textbox|input|field)$/.test(identifier)) {
    return 'textbox';
  }
  if (/checkbox$/.test(identifier)) {
    return 'checkbox';
  }
  if (/radio$/.test(identifier)) {
    return 'radio';
  }
  if (/combobox|select$/.test(identifier)) {
    return 'combobox';
  }
  if (/link$/.test(identifier)) {
    return 'link';
  }
  if (/heading$/.test(identifier)) {
    return 'heading';
  }
  if (/tab$/.test(identifier)) {
    return 'tab';
  }
  if (/menuitem$/.test(identifier)) {
    return 'menuitem';
  }
  return undefined;
}

function elementsForRole(role: LocatorRole | undefined): string {
  switch (role) {
    case 'button':
      return 'button, input[type="button"], input[type="submit"], [role="button"]';
    case 'checkbox':
      return 'input[type="checkbox"], [role="checkbox"]';
    case 'combobox':
      return 'select, [role="combobox"]';
    case 'heading':
      return 'h1, h2, h3, h4, h5, h6, [role="heading"]';
    case 'link':
      return 'a[href], [role="link"]';
    case 'menuitem':
      return '[role="menuitem"]';
    case 'radio':
      return 'input[type="radio"], [role="radio"]';
    case 'tab':
      return '[role="tab"]';
    case 'textbox':
      return 'input:not([type="hidden"]), textarea, [role="textbox"]';
    default:
      return '*';
  }
}

function candidatesFromKey(page: Page, key: string): RuntimeLocatorCandidate[] {
  const tokens = keyTokens(key);
  if (tokens.length === 0) {
    return [];
  }

  const role = roleFromKey(key);
  const namePattern = new RegExp(tokens.map(escapeRegExp).join('|'), 'i');
  const candidates: RuntimeLocatorCandidate[] = [];
  const seen = new Set<string>();
  const add = (locator: Locator, description: string): void => {
    if (!seen.has(description)) {
      seen.add(description);
      candidates.push({
        locator,
        description,
        expression: `this.page.${description}`,
        expectedRole: role,
      });
    }
  };

  if (role) {
    add(
      page.getByRole(role, { name: namePattern }),
      `getByRole(${JSON.stringify(role)}, { name: ${namePattern} })`,
    );
  }
  add(page.getByLabel(namePattern), `getByLabel(${namePattern})`);
  add(page.getByPlaceholder(namePattern), `getByPlaceholder(${namePattern})`);

  const elementSelector = elementsForRole(role);
  const attributes = [
    'name',
    'id',
    'aria-label',
    'placeholder',
    'data-testid',
    'autocomplete',
    'title',
  ] as const;
  for (const token of tokens) {
    for (const attribute of attributes) {
      const selector = `:is(${elementSelector})[${attribute}*=${cssString(token)} i]`;
      add(page.locator(selector), `locator(${JSON.stringify(selector)})`);
    }
  }

  return candidates;
}

function isSensitiveKey(key: string): boolean {
  return /(?:password|secret|token|credential)/i.test(key);
}

function modeLabel(mode: SelfHealingMode): string {
  switch (mode) {
    case 'adaptive':
      return 'Adaptive';
    case 'predictive':
      return 'Predictive';
    case 'adaptive-predictive':
      return 'Adaptive-Predictive';
  }
}

function healingEventName(mode: SelfHealingMode): string {
  switch (mode) {
    case 'adaptive':
      return 'adaptive-healing';
    case 'predictive':
      return 'predictive-healing';
    case 'adaptive-predictive':
      return 'adaptive-predictive-healing';
  }
}

function printableLocator(key: string, locator: Locator, sensitive = false): string {
  return sensitive || isSensitiveKey(key) ? '[redacted]' : locator.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}

export class LocatorResolver {
  constructor(
    private readonly page: Page,
    private readonly testInfo: TestInfo,
    private readonly options: SelfHealingOptions,
    private readonly registry = new LocatorRegistry(),
  ) {}

  async resolve(key: string, primary: Locator): Promise<Locator> {
    if (!this.options.enabled) {
      return primary;
    }

    if (this.options.mode === 'predictive') {
      let primaryStatus = await inspect(primary, true);
      if (primaryStatus === 'ready') {
        return primary;
      }
      if (primaryStatus === 'ambiguous') {
        throw new Error(`Primary locator "${key}" matched multiple elements`);
      }

      let primaryWaitExpired = false;
      if (primaryStatus === 'missing' || primaryStatus === 'hidden') {
        try {
          await primary.waitFor({
            state: 'visible',
            timeout: locatorResolutionWaitTimeoutMs,
          });
        } catch (error) {
          if (!(error instanceof errors.TimeoutError)) {
            throw error;
          }
          primaryWaitExpired = true;
        }
        primaryStatus = await inspect(primary, true);
        if (primaryStatus === 'ready') {
          return primary;
        }
        if (primaryStatus === 'ambiguous') {
          throw new Error(`Primary locator "${key}" matched multiple elements`);
        }
      }

      const entry = await this.registry.get(key);
      if (primaryWaitExpired) {
        console.info(
          `[Self-Healing][Predictive] 5-second primary wait expired; key="${key}", primary=${JSON.stringify(printableLocator(key, primary, entry?.sensitive))}; moving to saved or runtime-inferred candidates.`,
        );
      } else {
        console.info(
          `[Self-Healing][Predictive] Primary locator is not usable; key="${key}", primary=${JSON.stringify(printableLocator(key, primary, entry?.sensitive))}; moving to saved or runtime-inferred candidates.`,
        );
      }

      return this.resolvePredictively(key, entry);
    }

    let entry = await this.registry.get(key);
    if (!entry) {
      entry = {
        key,
        primaryDescription: 'Primary locator supplied by the page object at runtime',
        fingerprint: {},
        candidates: [],
        updatedAt: new Date().toISOString(),
      };
    }

    let primaryCount = await primary.count();
    if (primaryCount === 0) {
      try {
        await primary.waitFor({ state: 'visible', timeout: locatorResolutionWaitTimeoutMs });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) {
          throw error;
        }
      }
      primaryCount = await primary.count();
      if (primaryCount === 0 && entry.candidates.length > 0) {
        const sensitive = entry.sensitive ?? isSensitiveKey(key);
        const candidateValues = sensitive
          ? '[redacted]'
          : entry.candidates.map(candidateDescription).join('; ');
        console.info(
          `[Self-Healing][${modeLabel(this.options.mode)}] 5-second primary wait expired; key="${key}", primary=${JSON.stringify(printableLocator(key, primary, sensitive))}, candidates=[${candidateValues}]; moving to learned candidates.`,
        );
        if (this.options.mode === 'adaptive-predictive') {
          try {
            return await this.resolveWithCandidates(key, primary, entry, false);
          } catch (error) {
            if (
              !(error instanceof Error) ||
              error.message !== `No unique, visible learned candidate could heal locator "${key}"`
            ) {
              throw error;
            }
            console.info(
              `[Self-Healing][Adaptive-Predictive] Learned candidates did not resolve "${key}"; moving to runtime-inferred candidates.`,
            );
            return this.resolvePredictively(key, entry, 'adaptive-predictive');
          }
        }
        return this.resolveWithCandidates(key, primary, entry, false);
      }
    }
    if (primaryCount > 1) {
      throw new Error(`Primary locator "${key}" matched multiple elements`);
    }
    if (primaryCount === 1) {
      const primaryIsUsable =
        (await primary.isVisible()) &&
        (!(entry.actionable ?? false) || (await primary.isEnabled()));
      if (!primaryIsUsable) {
        return primary;
      }
      await this.learn(entry, primary);
      return primary;
    }
    if (this.options.mode === 'adaptive-predictive') {
      const sensitive = entry.sensitive ?? isSensitiveKey(key);
      console.info(
        `[Self-Healing][Adaptive-Predictive] 5-second primary wait expired; key="${key}", primary=${JSON.stringify(printableLocator(key, primary, sensitive))}, no learned candidates available; moving to runtime-inferred candidates.`,
      );
      return this.resolvePredictively(key, entry, 'adaptive-predictive');
    }
    if (this.options.mode === 'adaptive') {
      throw new Error(
        `Primary locator "${key}" matched no elements; adaptive mode does not replace failed locators`,
      );
    }

    return this.resolveWithCandidates(key, primary, entry, true);
  }

  private async learn(entry: LocatorRegistryEntry, primary: Locator): Promise<void> {
    const metadata = await readMetadata(primary, entry.fingerprint);
    const fingerprint = createFingerprint(entry, metadata);
    const verifiedCandidates: LocatorCandidate[] = [];

    for (const candidate of candidatesFromFingerprint(fingerprint, entry.primaryDescriptor)) {
      const candidateLocator = toLocator(this.page, candidate);
      if (
        (await inspect(candidateLocator, entry.actionable ?? false)) === 'ready' &&
        (await refersToSameElement(primary, candidateLocator))
      ) {
        verifiedCandidates.push(candidate);
      }
    }

    const updatedEntry: LocatorRegistryEntry = {
      ...entry,
      fingerprint,
      sensitive: entry.sensitive ?? metadata.sensitive,
      candidates: verifiedCandidates,
      updatedAt: new Date().toISOString(),
    };
    await this.registry.upsert(updatedEntry);
    await this.attach({
      event:
        this.options.mode === 'adaptive-predictive'
          ? 'adaptive-predictive-learning'
          : 'adaptive-learning',
      mode: this.options.mode,
      key: entry.key,
      candidates: verifiedCandidates.map(candidateLabel),
      fingerprint: { role: fingerprint.role, tagName: fingerprint.tagName },
    });
  }

  private async resolvePredictively(
    key: string,
    entry: LocatorRegistryEntry | undefined,
    mode: SelfHealingMode = 'predictive',
  ): Promise<Locator> {
    const keyCandidates = candidatesFromKey(this.page, key);
    const savedCandidates = (entry?.candidates ?? []).map(
      (candidate): RuntimeLocatorCandidate => ({
        locator: toLocator(this.page, candidate),
        description: candidateDescription(candidate),
        expression: candidateExpression(candidate),
        registryCandidate: candidate,
      }),
    );
    const candidates = [...savedCandidates, ...keyCandidates];
    if (candidates.length === 0) {
      throw new Error(`No runtime locator candidates could be inferred from key "${key}"`);
    }
    const sensitive = entry?.sensitive ?? isSensitiveKey(key);
    const candidateValues = sensitive
      ? '[redacted]'
      : candidates.map((candidate) => candidate.description).join('; ');
    console.info(
      `[Self-Healing][${modeLabel(mode)}] Candidates for key="${key}": ${candidateValues}`,
    );

    let statuses = await Promise.all(candidates.map(({ locator }) => inspect(locator, true)));
    if (!statuses.includes('ready') && statuses.includes('ambiguous')) {
      throw new Error(`Predictive locator candidates for "${key}" matched multiple elements`);
    }
    if (!statuses.includes('ready')) {
      const waitingCandidates = candidates.filter((_, index) => {
        const status = statuses[index];
        return status === 'missing' || status === 'hidden';
      });
      if (waitingCandidates.length > 0) {
        const firstLocator = waitingCandidates[0]?.locator;
        if (firstLocator) {
          const combinedLocator = waitingCandidates
            .slice(1)
            .reduce((combined, candidate) => combined.or(candidate.locator), firstLocator);
          try {
            await combinedLocator
              .first()
              .waitFor({ state: 'visible', timeout: locatorResolutionWaitTimeoutMs });
          } catch (error) {
            if (!(error instanceof errors.TimeoutError)) {
              throw error;
            }
          }
        }
      }
      statuses = await Promise.all(candidates.map(({ locator }) => inspect(locator, true)));
    }

    const usable: Array<{
      candidate: RuntimeLocatorCandidate;
      metadata: ElementMetadata;
    }> = [];
    const ambiguous: RuntimeLocatorCandidate[] = [];
    for (const [index, candidate] of candidates.entries()) {
      const status = statuses[index];
      if (status === 'ambiguous') {
        ambiguous.push(candidate);
        continue;
      }
      if (status !== 'ready') {
        continue;
      }

      const metadata = await readMetadata(candidate.locator, entry?.fingerprint ?? {});
      if (candidate.expectedRole && metadata.role !== candidate.expectedRole) {
        continue;
      }
      if (
        candidate.expectedRole === 'textbox' &&
        !(await candidate.locator.isEditable())
      ) {
        continue;
      }
      if (
        candidate.registryCandidate &&
        entry &&
        !fingerprintMatches(entry.fingerprint, metadata, candidate.registryCandidate)
      ) {
        continue;
      }

      usable.push({ candidate, metadata });
    }

    if (usable.length === 0) {
      if (ambiguous.length > 0) {
        throw new Error(
          `${modeLabel(mode)} locator candidates for "${key}" matched multiple elements`,
        );
      }
      throw new Error(`No unique, visible, usable locator could be inferred for "${key}"`);
    }

    const selected = usable[0];
    for (const match of usable.slice(1)) {
      if (!(await refersToSameElement(selected.candidate.locator, match.candidate.locator))) {
        throw new Error(
          `${modeLabel(mode)} locator candidates for "${key}" identify different elements`,
        );
      }
    }

    const selectedLocator = sensitive ? '[redacted]' : selected.candidate.description;
    await this.attach({
      event: healingEventName(mode),
      key,
      mode,
      primary: sensitive
        ? '[redacted]'
        : entry?.primaryDescription ?? 'Primary locator supplied by the page object at runtime',
      selectedCandidate: selectedLocator,
      locatorExpression: sensitive ? undefined : selected.candidate.expression,
      sensitive,
      fingerprint: { role: selected.metadata.role, tagName: selected.metadata.tagName },
    });
    await this.attachHealingSummary({
      testTitle: this.testInfo.title,
      mode,
      key,
      selectedLocator,
    });
    return selected.candidate.locator;
  }

  private async resolveWithCandidates(
    key: string,
    primary: Locator,
    entry: LocatorRegistryEntry,
    waitForPrimaryWhenNoCandidates: boolean,
  ): Promise<Locator> {
    if (entry.candidates.length === 0 && waitForPrimaryWhenNoCandidates) {
      try {
        await primary.waitFor({ state: 'visible', timeout: locatorResolutionWaitTimeoutMs });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) {
          throw error;
        }
      }
      const primaryCount = await primary.count();
      if (primaryCount > 1) {
        throw new Error(`Primary locator "${key}" matched multiple elements`);
      }
      if (
        primaryCount === 1 &&
        (await primary.isVisible()) &&
        (!(entry.actionable ?? false) || (await primary.isEnabled()))
      ) {
        return primary;
      }
    }
    if (entry.candidates.length === 0) {
      throw new Error(
        `No learned locator candidates exist for "${key}"; run adaptive mode successfully first`,
      );
    }

    const candidateLocators = entry.candidates.map((candidate) => toLocator(this.page, candidate));
    const initialStatuses = await Promise.all(
      candidateLocators.map((locator) => inspect(locator, entry.actionable ?? false)),
    );
    const firstStatus = initialStatuses[0];
    if (
      firstStatus !== undefined &&
      (firstStatus === 'missing' || firstStatus === 'hidden') &&
      initialStatuses.every((status) => status !== 'ready' && status !== 'ambiguous')
    ) {
      try {
        await candidateLocators[0].waitFor({
          state: 'visible',
          timeout: locatorResolutionWaitTimeoutMs,
        });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) {
          throw error;
        }
      }
    }

    for (const [index, candidate] of entry.candidates.entries()) {
      const locator = candidateLocators[index];
      const status = await inspect(locator, entry.actionable ?? false);

      if (status === 'ambiguous') {
        throw new Error(
          `${modeLabel(this.options.mode)} ${candidateLabel(candidate)} for "${key}" matched multiple elements`,
        );
      }
      if (status !== 'ready') {
        continue;
      }

      const metadata = await readMetadata(locator, entry.fingerprint);
      if (!fingerprintMatches(entry.fingerprint, metadata, candidate)) {
        continue;
      }

      const sensitive = entry.sensitive ?? isSensitiveKey(key);
      const selectedLocator = sensitive ? '[redacted]' : candidateDescription(candidate);
      await this.attach({
        event: healingEventName(this.options.mode),
        key,
        mode: this.options.mode,
        primary: sensitive ? '[redacted]' : entry.primaryDescription,
        selectedCandidate: selectedLocator,
        locatorExpression: sensitive ? undefined : candidateExpression(candidate),
        sensitive,
        fingerprint: { role: entry.fingerprint.role, tagName: entry.fingerprint.tagName },
      });
      await this.attachHealingSummary({
        testTitle: this.testInfo.title,
        mode: this.options.mode,
        key,
        selectedLocator,
      });
      return locator;
    }

    throw new Error(`No unique, visible learned candidate could heal locator "${key}"`);
  }

  private async attach(event: Record<string, unknown>): Promise<void> {
    const healingEvent = typeof event.event === 'string' && event.event.endsWith('-healing');
    const payload = {
      ...event,
      occurredAt: new Date().toISOString(),
      ...(healingEvent
        ? {
            id: randomUUID(),
            testTitle: this.testInfo.title,
          }
        : {}),
    };
    await this.testInfo.attach(`alr-${String(event.event)}-${String(event.key)}`, {
      body: JSON.stringify(payload, null, 2),
      contentType: 'application/json',
    });
    if (healingEvent) {
      const directory = path.resolve(__dirname, 'locator-dashboard-data');
      await mkdir(directory, { recursive: true });
      await writeFile(
        path.join(directory, `${String(payload.id)}.json`),
        `${JSON.stringify(payload, null, 2)}\n`,
        { encoding: 'utf8', flag: 'wx' },
      );
    }
  }

  private async attachHealingSummary(summary: {
    testTitle: string;
    mode: SelfHealingOptions['mode'];
    key: string;
    selectedLocator: string;
  }): Promise<void> {
    const mode = modeLabel(summary.mode);
    const description = `This test case has been healed using self-healing. Mode: ${mode}. Locator used: ${summary.selectedLocator}`;
    this.testInfo.annotations.push({ type: 'self-healing', description });
    const body = `<!doctype html>
<html>
  <body>
    <p style="color: #008000; font-weight: bold;">This test case has been healed using self-healing.</p>
    <p><strong>Mode:</strong> ${escapeHtml(mode)}</p>
    <p><strong>Test:</strong> ${escapeHtml(summary.testTitle)}</p>
    <p><strong>Locator key:</strong> ${escapeHtml(summary.key)}</p>
    <p><strong>Locator used:</strong> <code>${escapeHtml(summary.selectedLocator)}</code></p>
  </body>
</html>`;
    await this.testInfo.attach(`SELF-HEALED (${mode}): ${summary.selectedLocator}`, {
      body,
      contentType: 'text/html',
    });
  }
}
