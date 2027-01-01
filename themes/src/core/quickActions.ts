import type { Language } from '../i18n';
import type { HostPlatform } from './client';

export const QUICK_LABEL_MAX = 24;
export const QUICK_CONTENT_MAX = 2000;
export const QUICK_ACTIONS_MAX = 100;
export const QUICK_PROFILES_MAX = 20;
export const QUICK_PROFILE_NAME_MAX = 40;

export type Modifier = 'primary' | 'control' | 'alt' | 'shift' | 'win';
export const MODIFIER_ORDER: Modifier[] = ['primary', 'control', 'alt', 'shift', 'win'];

export const NAMED_KEYS = [
  'enter',
  'esc',
  'tab',
  'space',
  'backspace',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
] as const;
export type NamedKey = (typeof NAMED_KEYS)[number];

export const PUNCTUATION_KEYS = [
  'minus',
  'equal',
  'left_bracket',
  'right_bracket',
  'backslash',
  'semicolon',
  'quote',
  'comma',
  'period',
  'slash',
] as const;
export type PunctuationKey = (typeof PUNCTUATION_KEYS)[number];

export const FUNCTION_KEYS = [
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'f11',
  'f12',
] as const;
export type FunctionKey = (typeof FUNCTION_KEYS)[number];

export const LETTER_KEYS = [
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
  'j',
  'k',
  'l',
  'm',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'w',
  'x',
  'y',
  'z',
] as const;
export type LetterKey = (typeof LETTER_KEYS)[number];

export const DIGIT_KEYS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export type DigitKey = (typeof DIGIT_KEYS)[number];

export type KeyName = NamedKey | PunctuationKey | FunctionKey | LetterKey | DigitKey;

export const KEY_NAME_SET: Record<string, true> = {};
NAMED_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});
PUNCTUATION_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});
FUNCTION_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});
LETTER_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});
DIGIT_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});

export type LocalizedText = string | { zh: string; en: string };

export interface KeyQuickAction {
  id: string;
  kind: 'key';
  key: KeyName;
  modifiers: Modifier[];
  label?: LocalizedText;
}

export interface TemplateQuickAction {
  id: string;
  kind: 'template';
  label: LocalizedText;
  content: LocalizedText;
}

export type QuickAction = KeyQuickAction | TemplateQuickAction;

export interface QuickActionProfile {
  id: string;
  name: string;
  active: boolean;
  actions: QuickAction[];
}

export function isKeyName(value: unknown): value is KeyName {
  return typeof value === 'string' && KEY_NAME_SET[value] === true;
}

function charLen(value: string): number {
  return Array.from(value).length;
}

function isLocalizedText(
  value: unknown,
  maxChars: number,
  allowBlank: boolean,
): value is LocalizedText {
  if (typeof value === 'string') {
    const length = charLen(value);
    if (length === 0 || length > maxChars) return false;
    return allowBlank || value.trim().length > 0;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 2 || !keys.includes('zh') || !keys.includes('en')) return false;
  if (typeof record.zh !== 'string' || typeof record.en !== 'string') return false;
  for (const text of [record.zh, record.en]) {
    const length = charLen(text);
    if (length === 0 || length > maxChars) return false;
    if (!allowBlank && text.trim().length === 0) return false;
  }
  return true;
}

function parseAction(raw: unknown): QuickAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(value.id)) return null;
  const keys = Object.keys(value);

  if (value.kind === 'key') {
    if (
      keys.some(
        (key) => !['id', 'kind', 'key', 'modifiers', 'label'].includes(key),
      )
    ) {
      return null;
    }
    if (!isKeyName(value.key)) return null;
    if (!Array.isArray(value.modifiers) || value.modifiers.length > MODIFIER_ORDER.length) {
      return null;
    }
    const modifiers: Modifier[] = [];
    for (const item of value.modifiers) {
      if (
        typeof item !== 'string' ||
        !MODIFIER_ORDER.includes(item as Modifier) ||
        modifiers.includes(item as Modifier)
      ) {
        return null;
      }
      modifiers.push(item as Modifier);
    }
    let label: LocalizedText | undefined;
    if (Object.prototype.hasOwnProperty.call(value, 'label')) {
      if (value.label === null || value.label === undefined) return null;
      if (!isLocalizedText(value.label, QUICK_LABEL_MAX, false)) return null;
      label = typeof value.label === 'string' ? value.label.trim() : value.label;
    }
    const action: KeyQuickAction = {
      id: value.id,
      kind: 'key',
      key: value.key,
      modifiers: sortModifiers(modifiers),
    };
    if (label !== undefined) action.label = label;
    return action;
  }

  if (value.kind === 'template') {
    if (
      keys.length !== 4 ||
      !keys.includes('id') ||
      !keys.includes('kind') ||
      !keys.includes('label') ||
      !keys.includes('content')
    ) {
      return null;
    }
    if (!isLocalizedText(value.label, QUICK_LABEL_MAX, false)) return null;
    if (!isLocalizedText(value.content, QUICK_CONTENT_MAX, false)) return null;
    const label =
      typeof value.label === 'string' ? value.label.trim() : { zh: value.label.zh, en: value.label.en };
    const content =
      typeof value.content === 'string'
        ? value.content
        : { zh: value.content.zh, en: value.content.en };
    return { id: value.id, kind: 'template', label, content };
  }

  return null;
}

export function defaultQuickActions(): QuickAction[] {
  return [
    { id: 'default-enter', kind: 'key', key: 'enter', modifiers: [] },
    { id: 'default-option-enter', kind: 'key', key: 'enter', modifiers: ['alt'] },
    { id: 'default-esc', kind: 'key', key: 'esc', modifiers: [] },
    { id: 'default-tab', kind: 'key', key: 'tab', modifiers: [] },
    {
      id: 'default-new-thread',
      kind: 'key',
      key: 'n',
      modifiers: ['primary'],
    },
    {
      id: 'default-continue',
      kind: 'template',
      label: { zh: '继续', en: 'Continue' },
      content: { zh: '继续', en: 'Continue' },
    },
    {
      id: 'default-explain',
      kind: 'template',
      label: { zh: '解释这段代码', en: 'Explain this code' },
      content: { zh: '解释这段代码', en: 'Explain this code' },
    },
  ];
}

export function normalizeQuickActionOrder(actions: QuickAction[]): QuickAction[] {
  const keys: QuickAction[] = actions.filter((action) => action.kind === 'key');
  const templates: QuickAction[] = actions.filter((action) => action.kind === 'template');
  return keys.concat(templates);
}

function validProfileId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(value);
}

export function isValidQuickProfileName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const length = charLen(value);
  return (
    length >= 1 &&
    length <= QUICK_PROFILE_NAME_MAX &&
    value.trim().length > 0 &&
    !/\p{Cc}/u.test(value)
  );
}

export function activeQuickProfile(
  profiles: QuickActionProfile[],
): QuickActionProfile | null {
  if (profiles.length === 0) return null;
  return profiles.find((profile) => profile.active) || profiles[0];
}

export function parseQuickProfiles(raw: unknown): QuickActionProfile[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1 || !keys.includes('profiles')) return null;
  if (!Array.isArray(record.profiles)) return null;
  const list = record.profiles as unknown[];
  if (list.length > QUICK_PROFILES_MAX) return null;
  const profiles: QuickActionProfile[] = [];
  const profileIds = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const value = entry as Record<string, unknown>;
    const entryKeys = Object.keys(value);
    if (
      entryKeys.length !== 4 ||
      !entryKeys.includes('id') ||
      !entryKeys.includes('name') ||
      !entryKeys.includes('active') ||
      !entryKeys.includes('actions')
    ) {
      return null;
    }
    if (!validProfileId(value.id) || !isValidQuickProfileName(value.name)) return null;
    if (profileIds.has(value.id)) return null;
    profileIds.add(value.id);
    if (typeof value.active !== 'boolean') return null;
    if (!Array.isArray(value.actions) || value.actions.length > QUICK_ACTIONS_MAX) return null;
    const actions: QuickAction[] = [];
    const actionIds = new Set<string>();
    for (const rawAction of value.actions as unknown[]) {
      const action = parseAction(rawAction);
      if (!action || actionIds.has(action.id)) return null;
      actionIds.add(action.id);
      actions.push(action);
    }
    profiles.push({
      id: value.id,
      name: value.name,
      active: value.active,
      actions,
    });
  }
  if (profiles.length > 0 && profiles.filter((profile) => profile.active).length !== 1) {
    return null;
  }
  return profiles;
}

function cloneLocalizedText(value: LocalizedText): LocalizedText {
  return typeof value === 'string' ? value : { zh: value.zh, en: value.en };
}

export function cloneQuickActions(actions: QuickAction[]): QuickAction[] {
  return actions.map((action) => {
    if (action.kind === 'key') {
      const clone: KeyQuickAction = {
        id: action.id,
        kind: 'key',
        key: action.key,
        modifiers: action.modifiers.slice(),
      };
      if (action.label !== undefined) clone.label = cloneLocalizedText(action.label);
      return clone;
    }
    return {
      id: action.id,
      kind: 'template',
      label: cloneLocalizedText(action.label),
      content: cloneLocalizedText(action.content),
    };
  });
}

export function createDefaultQuickProfile(lang: Language): QuickActionProfile {
  return {
    id: newQuickProfileId(),
    name: lang === 'zh' ? '默认' : 'Default',
    active: true,
    actions: defaultQuickActions(),
  };
}

export function nextQuickProfileName(
  profiles: QuickActionProfile[],
  lang: Language,
): string {
  const base = lang === 'zh' ? '新分组' : 'New group';
  const names = new Set(profiles.map((profile) => profile.name));
  if (!names.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = base + ' ' + index;
    if (!names.has(candidate)) return candidate;
  }
  return base;
}

export function selectQuickProfile(
  profiles: QuickActionProfile[],
  id: string,
): QuickActionProfile[] | null {
  if (!profiles.some((profile) => profile.id === id)) return null;
  return profiles.map((profile) => ({ ...profile, active: profile.id === id }));
}

export function addQuickProfile(
  profiles: QuickActionProfile[],
  id: string,
  lang: Language,
): QuickActionProfile[] | null {
  if (profiles.length >= QUICK_PROFILES_MAX) return null;
  if (!validProfileId(id) || profiles.some((profile) => profile.id === id)) return null;
  const current = activeQuickProfile(profiles);
  const next = profiles.map((profile) => ({ ...profile, active: false }));
  next.push({
    id,
    name: nextQuickProfileName(profiles, lang),
    active: true,
    actions: current ? cloneQuickActions(current.actions) : defaultQuickActions(),
  });
  return next;
}

export function renameQuickProfileById(
  profiles: QuickActionProfile[],
  id: string,
  name: string,
): QuickActionProfile[] | null {
  if (!isValidQuickProfileName(name)) return null;
  if (!profiles.some((profile) => profile.id === id)) return null;
  const trimmed = name.trim();
  return profiles.map((profile) =>
    profile.id === id ? { ...profile, name: trimmed } : profile,
  );
}

export function deleteQuickProfileById(
  profiles: QuickActionProfile[],
  id: string,
): QuickActionProfile[] | null {
  if (profiles.length <= 1) return null;
  if (!profiles.some((profile) => profile.id === id)) return null;
  const remaining = profiles.filter((profile) => profile.id !== id);
  if (!remaining.some((profile) => profile.active)) {
    return remaining.map((profile, index) => ({ ...profile, active: index === 0 }));
  }
  return remaining;
}

let fallbackId = 0;

function newRandomHex(bytesLength: number): string {
  try {
    const bytes = new Uint8Array(bytesLength);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    fallbackId += 1;
    return Date.now().toString(16) + fallbackId.toString(16);
  }
}

export function newQuickActionId(): string {
  return 'qa-' + Date.now().toString(36) + '-' + newRandomHex(4);
}

export function newQuickProfileId(): string {
  return 'qp-' + Date.now().toString(36) + '-' + newRandomHex(4);
}

export function resolveQuickText(value: LocalizedText | undefined, lang: Language): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  return lang === 'zh' ? value.zh || value.en : value.en || value.zh;
}

const MAC_KEY_GLYPH: Record<KeyName, string> = {
  enter: '⏎',
  esc: 'Esc',
  tab: 'Tab',
  space: 'Space',
  backspace: '⌫',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  home: 'Home',
  end: 'End',
  minus: '-',
  equal: '=',
  left_bracket: '[',
  right_bracket: ']',
  backslash: '\\',
  semicolon: ';',
  quote: "'",
  comma: ',',
  period: '.',
  slash: '/',
  f1: 'F1',
  f2: 'F2',
  f3: 'F3',
  f4: 'F4',
  f5: 'F5',
  f6: 'F6',
  f7: 'F7',
  f8: 'F8',
  f9: 'F9',
  f10: 'F10',
  f11: 'F11',
  f12: 'F12',
  a: 'A',
  b: 'B',
  c: 'C',
  d: 'D',
  e: 'E',
  f: 'F',
  g: 'G',
  h: 'H',
  i: 'I',
  j: 'J',
  k: 'K',
  l: 'L',
  m: 'M',
  n: 'N',
  o: 'O',
  p: 'P',
  q: 'Q',
  r: 'R',
  s: 'S',
  t: 'T',
  u: 'U',
  v: 'V',
  w: 'W',
  x: 'X',
  y: 'Y',
  z: 'Z',
  '0': '0',
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
};

export function keyGlyph(key: KeyName, _platform?: HostPlatform): string {
  return MAC_KEY_GLYPH[key];
}

export function sortModifiers(modifiers: Modifier[]): Modifier[] {
  return MODIFIER_ORDER.filter((modifier) => modifiers.includes(modifier));
}

export function comboGlyph(
  modifiers: Modifier[],
  key: KeyName,
  platform: HostPlatform,
): string {
  const selected = new Set(modifiers);
  if (platform === 'windows') {
    const parts: string[] = [];
    if (selected.has('primary') || selected.has('control')) parts.push('Ctrl');
    if (selected.has('win')) parts.push('Win');
    if (selected.has('alt')) parts.push('Alt');
    if (selected.has('shift')) parts.push('Shift');
    parts.push(keyGlyph(key, platform));
    return parts.join('+');
  }
  let prefix = '';
  if (selected.has('control')) prefix += '⌃';
  if (selected.has('alt')) prefix += '⌥';
  if (selected.has('shift')) prefix += '⇧';
  if (selected.has('primary') || selected.has('win')) prefix += '⌘';
  return prefix + keyGlyph(key, platform);
}

export function actionComboGlyph(action: KeyQuickAction, platform: HostPlatform): string {
  return comboGlyph(action.modifiers, action.key, platform);
}

export interface ModifierOption {
  id: Modifier;
  glyph: string;
  label: string;
}

export function modifierOptions(platform: HostPlatform): ModifierOption[] {
  if (platform === 'windows') {
    return [
      { id: 'primary', glyph: 'Ctrl', label: '' },
      { id: 'win', glyph: '⊞', label: 'Win' },
      { id: 'alt', glyph: 'Alt', label: '' },
      { id: 'shift', glyph: 'Shift', label: '' },
    ];
  }
  return [
    { id: 'primary', glyph: '⌘', label: 'Command' },
    { id: 'control', glyph: '⌃', label: 'Control' },
    { id: 'alt', glyph: '⌥', label: 'Option' },
    { id: 'shift', glyph: '⇧', label: 'Shift' },
  ];
}

export function normalizeModifiersForPlatform(
  platform: HostPlatform,
  modifiers: Modifier[],
): Modifier[] {
  let next = modifiers.slice();
  if (platform === 'windows') {
    if (next.includes('control')) {
      next = next.filter((modifier) => modifier !== 'control');
      if (!next.includes('primary')) next.push('primary');
    }
  }
  return sortModifiers(next);
}

export function appendTemplateText(current: string, value: string): string {
  return insertTemplateText(current, value, current.length, current.length).text;
}

export function insertTemplateText(
  current: string,
  value: string,
  start: number,
  end: number,
): { text: string; caret: number } {
  const from = Math.max(0, Math.min(Number.isFinite(start) ? Math.floor(start) : 0, current.length));
  const to = Math.max(0, Math.min(Number.isFinite(end) ? Math.floor(end) : 0, current.length));
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const before = current.slice(0, lo);
  const after = current.slice(hi);
  const lead =
    before &&
    !/\s$/.test(before) &&
    !/[，。；：！？]$/.test(before) &&
    !/^[\s,.;:!?，。；：！？]/.test(value)
      ? ' '
      : '';
  const tail =
    after &&
    !/^\s/.test(after) &&
    !/^[,.;:!?，。；：！？]/.test(after) &&
    !/\s$/.test(value) &&
    !/[，。；：！？]$/.test(value)
      ? ' '
      : '';
  return {
    text: before + lead + value + tail + after,
    caret: lo + lead.length + value.length,
  };
}
