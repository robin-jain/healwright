export type LocatorRole =
  | 'button'
  | 'checkbox'
  | 'combobox'
  | 'heading'
  | 'link'
  | 'menuitem'
  | 'radio'
  | 'tab'
  | 'textbox';

export type SelfHealingMode = 'adaptive' | 'predictive' | 'adaptive-predictive';

export interface SelfHealingOptions {
  enabled: boolean;
  mode: SelfHealingMode;
}

export const defaultSelfHealingOptions: SelfHealingOptions = {
  enabled: true,
  mode: 'adaptive',
};

export interface LocatorFingerprint {
  role?: LocatorRole;
  accessibleName?: string;
  tagName?: string;
  id?: string;
  testId?: string;
  name?: string;
  placeholder?: string;
  label?: string;
  ariaLabel?: string;
}

export type LocatorCandidate =
  | { kind: 'role'; role: LocatorRole; name: string }
  | { kind: 'label' | 'placeholder' | 'testId' | 'text'; value: string }
  | { kind: 'attribute'; attribute: 'id' | 'name'; value: string };

export interface LocatorRegistryEntry {
  key: string;
  primaryDescription: string;
  primaryDescriptor?: LocatorCandidate;
  fingerprint: LocatorFingerprint;
  sensitive?: boolean;
  actionable?: boolean;
  candidates: LocatorCandidate[];
  updatedAt: string;
}

export interface LocatorRegistryData {
  version: 1;
  entries: Record<string, LocatorRegistryEntry>;
}
