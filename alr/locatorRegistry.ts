import { randomUUID } from 'node:crypto';
import { open, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  LocatorCandidate,
  LocatorFingerprint,
  LocatorRegistryData,
  LocatorRegistryEntry,
  LocatorRole,
} from './types';

const supportedRoles: ReadonlySet<string> = new Set([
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isErrorCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

function isLocatorRole(value: unknown): value is LocatorRole {
  return typeof value === 'string' && supportedRoles.has(value);
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value !== undefined && typeof value !== 'string') {
    throw new Error(`Invalid locator registry: "${key}" must be a string`);
  }
  return value;
}

function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  if (value !== undefined && typeof value !== 'boolean') {
    throw new Error(`Invalid locator registry: "${key}" must be a boolean`);
  }
  return value;
}

function parseFingerprint(value: unknown): LocatorFingerprint {
  if (!isRecord(value)) {
    throw new Error('Invalid locator registry: fingerprint must be an object');
  }

  const roleValue = value.role;
  if (roleValue !== undefined && !isLocatorRole(roleValue)) {
    throw new Error('Invalid locator registry: fingerprint role is unsupported');
  }

  return {
    role: roleValue,
    accessibleName: optionalString(value, 'accessibleName'),
    tagName: optionalString(value, 'tagName'),
    id: optionalString(value, 'id'),
    testId: optionalString(value, 'testId'),
    name: optionalString(value, 'name'),
    placeholder: optionalString(value, 'placeholder'),
    label: optionalString(value, 'label'),
    ariaLabel: optionalString(value, 'ariaLabel'),
  };
}

function parseCandidate(value: unknown): LocatorCandidate {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid locator registry: candidate must have a kind');
  }

  if (value.kind === 'role') {
    if (!isLocatorRole(value.role) || typeof value.name !== 'string') {
      throw new Error('Invalid locator registry: role candidate is malformed');
    }
    return { kind: 'role', role: value.role, name: value.name };
  }

  if (
    value.kind === 'label' ||
    value.kind === 'placeholder' ||
    value.kind === 'testId' ||
    value.kind === 'text'
  ) {
    if (typeof value.value !== 'string') {
      throw new Error(`Invalid locator registry: ${value.kind} candidate is malformed`);
    }
    return { kind: value.kind, value: value.value };
  }

  if (value.kind === 'attribute') {
    if ((value.attribute !== 'id' && value.attribute !== 'name') || typeof value.value !== 'string') {
      throw new Error('Invalid locator registry: attribute candidate is malformed');
    }
    return { kind: 'attribute', attribute: value.attribute, value: value.value };
  }

  throw new Error(`Invalid locator registry: unsupported candidate kind "${value.kind}"`);
}

function parseEntry(key: string, value: unknown): LocatorRegistryEntry {
  if (!isRecord(value) || value.key !== key) {
    throw new Error(`Invalid locator registry entry for "${key}"`);
  }
  if (typeof value.primaryDescription !== 'string' || !Array.isArray(value.candidates)) {
    throw new Error(`Invalid locator registry entry for "${key}"`);
  }
  if (typeof value.updatedAt !== 'string') {
    throw new Error(`Invalid locator registry entry for "${key}": updatedAt is required`);
  }

  return {
    key,
    primaryDescription: value.primaryDescription,
    primaryDescriptor:
      value.primaryDescriptor === undefined ? undefined : parseCandidate(value.primaryDescriptor),
    fingerprint: parseFingerprint(value.fingerprint),
    sensitive: optionalBoolean(value, 'sensitive'),
    actionable: optionalBoolean(value, 'actionable'),
    candidates: value.candidates.map(parseCandidate),
    updatedAt: value.updatedAt,
  };
}

function parseRegistry(raw: string): LocatorRegistryData {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.entries)) {
    throw new Error('Invalid locator registry: expected version 1 and an entries object');
  }

  const entries: Record<string, LocatorRegistryEntry> = {};
  for (const [key, value] of Object.entries(parsed.entries)) {
    entries[key] = parseEntry(key, value);
  }

  return { version: 1, entries };
}

function emptyRegistry(): LocatorRegistryData {
  return { version: 1, entries: {} };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export class LocatorRegistry {
  constructor(private readonly storagePath?: string) {}

  async get(key: string): Promise<LocatorRegistryEntry | undefined> {
    const registry = await this.read(this.filePathFor(key));
    return registry.entries[key];
  }

  async upsert(entry: LocatorRegistryEntry): Promise<void> {
    const filePath = this.filePathFor(entry.key);
    await mkdir(path.dirname(filePath), { recursive: true });
    const lockPath = `${filePath}.lock`;
    const lock = await this.acquireLock(lockPath);

    try {
      const registry = await this.read(filePath);
      registry.entries[entry.key] = entry;
      await this.writeAtomically(filePath, registry);
    } finally {
      await lock.close();
      try {
        await unlink(lockPath);
      } catch (error) {
        if (!isErrorCode(error, 'ENOENT')) {
          throw error;
        }
      }
    }
  }

  private filePathFor(key: string): string {
    if (this.storagePath && path.extname(this.storagePath) === '.json') {
      return this.storagePath;
    }

    const separator = key.indexOf('.');
    const pageName = key.slice(0, separator);
    if (separator < 1 || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(pageName)) {
      throw new Error(`Locator registry key "${key}" must start with a page name followed by "."`);
    }

    const directory =
      this.storagePath ?? path.resolve(process.cwd(), 'alr', 'locator-registry');
    return path.join(directory, `${pageName}.json`);
  }

  private async read(filePath: string): Promise<LocatorRegistryData> {
    try {
      return parseRegistry(await readFile(filePath, 'utf8'));
    } catch (error) {
      if (isErrorCode(error, 'ENOENT')) {
        return emptyRegistry();
      }
      throw error;
    }
  }

  private async acquireLock(lockPath: string) {
    const deadline = Date.now() + 5000;

    while (Date.now() < deadline) {
      try {
        return await open(lockPath, 'wx');
      } catch (error) {
        if (!isErrorCode(error, 'EEXIST')) {
          throw error;
        }
        await delay(25);
      }
    }

    throw new Error(`Timed out waiting for locator registry lock: ${lockPath}`);
  }

  private async writeAtomically(
    filePath: string,
    registry: LocatorRegistryData,
  ): Promise<void> {
    const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(registry, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    });

    try {
      await rename(temporaryPath, filePath);
    } catch (error) {
      try {
        await unlink(temporaryPath);
      } catch (cleanupError) {
        if (!isErrorCode(cleanupError, 'ENOENT')) {
          throw cleanupError;
        }
      }
      throw error;
    }
  }
}
