import type { Language } from '../i18n';
import type { HostPlatform } from './client';

export const QUICK_ACTIONS_KEY = 'cursordrop.quickActions';
const STORE_VERSION = 1;
export const QUICK_LABEL_MAX = 24;
export const QUICK_CONTENT_MAX = 2000;
export const QUICK_ACTIONS_MAX = 100;

export type Modifier = 'primary' | 'control' | 'alt' | 'shift';
export const MODIFIER_ORDER: Modifier[] = ['primary', 'control', 'alt', 'shift'];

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
] as const;
export type NamedKey = (typeof NAMED_KEYS)[number];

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

export type KeyName = NamedKey | FunctionKey | LetterKey;

export const KEY_NAME_SET: Record<string, true> = {};
NAMED_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});
FUNCTION_KEYS.forEach((key) => {
  KEY_NAME_SET[key] = true;
});
LETTER_KEYS.forEach((key) => {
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

  if (value.kind === 'key') {
    if (!isKeyName(value.key)) return null;
    if (!Array.isArray(value.modifiers)) return null;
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
    if (value.label !== undefined && value.label !== null) {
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
      label: { zh: '新建', en: 'New' },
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

export function loadQuickActions(): { actions: QuickAction[]; stored: boolean } {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(QUICK_ACTIONS_KEY);
  } catch {
    raw = null;
  }
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const data = parsed as Record<string, unknown>;
        if (data.version === STORE_VERSION && Array.isArray(data.actions)) {
          const list = data.actions as unknown[];
          const actions: QuickAction[] = [];
          const seen = new Set<string>();
          for (const entry of list) {
            const action = parseAction(entry);
            if (!action || seen.has(action.id)) continue;
            seen.add(action.id);
            actions.push(action);
          }
          if (actions.length > 0 || list.length === 0) {
            return {
              actions: normalizeQuickActionOrder(actions).slice(0, QUICK_ACTIONS_MAX),
              stored: true,
            };
          }
        }
      }
    } catch {
    }
  }
  return { actions: defaultQuickActions(), stored: false };
}

export function persistQuickActions(actions: QuickAction[]): boolean {
  const payload = JSON.stringify({
    version: STORE_VERSION,
    actions: normalizeQuickActionOrder(actions).slice(0, QUICK_ACTIONS_MAX),
  });
  try {
    window.localStorage.setItem(QUICK_ACTIONS_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

export function clearQuickActions(): void {
  try {
    window.localStorage.removeItem(QUICK_ACTIONS_KEY);
  } catch {
  }
}

let fallbackId = 0;

export function newQuickActionId(): string {
  let random = '';
  try {
    const bytes = new Uint8Array(4);
    window.crypto.getRandomValues(bytes);
    random = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    fallbackId += 1;
    random = Date.now().toString(16) + fallbackId.toString(16);
  }
  return 'qa-' + Date.now().toString(36) + '-' + random;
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
    if (selected.has('alt')) parts.push('Alt');
    if (selected.has('shift')) parts.push('Shift');
    parts.push(keyGlyph(key, platform));
    return parts.join('+');
  }
  let prefix = '';
  if (selected.has('control')) prefix += '⌃';
  if (selected.has('alt')) prefix += '⌥';
  if (selected.has('shift')) prefix += '⇧';
  if (selected.has('primary')) prefix += '⌘';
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

/**
 * Insert template text at the composer caret (replacing the active selection),
 * adding at most one space boundary on each side. Whitespace or punctuation
 * at that boundary suppresses it; full-width CJK punctuation closes a boundary
 * on either side, while ASCII trailing punctuation still gets a following
 * space. Empty sides (caret at the start/end) never receive a space.
 * Returns the new text and caret offset.
 */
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
